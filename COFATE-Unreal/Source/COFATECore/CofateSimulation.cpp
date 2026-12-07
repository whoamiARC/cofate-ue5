#include "CofateSimulation.h"
#include "CofateCharacter.h"
#include "CofateGameMode.h"
#include "CofateRenderFrame.h"
#include "Engine/World.h"
#include "HAL/PlatformMisc.h"
#include "HTTPModule.h"
#include "Dom/JsonObject.h"
#include "GameFramework/PlayerController.h"
#include "Interfaces/IHttpResponse.h"
#include "IPixelStreaming2Module.h"
#include "IPixelStreaming2Streamer.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Serialization/JsonSerializer.h"
#include "UObject/SoftObjectPath.h"

UCofateSimulation::UCofateSimulation()
{
    PrimaryComponentTick.bCanEverTick = true;
    ResidentClass = ACofateCharacter::StaticClass();
}

void UCofateSimulation::Connect(const ACofateEnvironment& Environment, const FString& SceneAssetId)
{
    ExpectedSceneAssetId = SceneAssetId.IsEmpty() ? Environment.SceneAssetId : SceneAssetId;
    ResidentVisuals = Environment.ResidentVisuals;
    bDiagnosticFloor = Environment.bShowDiagnosticFloor;
    FParse::Value(FCommandLine::Get(), TEXT("CofateWorld="), WorldId);
    FParse::Value(FCommandLine::Get(), TEXT("CofateBackend="), Endpoint);
    Credential = FPlatformMisc::GetEnvironmentVariable(TEXT("COFATE_UNREAL_BRIDGE_TOKEN"));
    FString ClassPath;
    if (FParse::Value(FCommandLine::Get(), TEXT("CofateCharacter="), ClassPath))
    {
        if (UClass* Loaded = FSoftClassPath(ClassPath).TryLoadClass<ACofateCharacter>()) ResidentClass = Loaded;
        else if (!ExpectedSceneAssetId.IsEmpty()) ResidentClass = nullptr;
    }
    FGuid Id;
    if (WorldId.IsEmpty() && Endpoint.IsEmpty()) return;
    if (!FGuid::ParseExact(WorldId, EGuidFormats::DigitsWithHyphens, Id) || Credential.Len() < 32 || !ResidentClass)
    {
        Endpoint.Reset();
        UE_LOG(LogTemp, Warning, TEXT("COFATE: configure the world UUID and renderer credential to connect."));
    }
    Endpoint.RemoveFromEnd(TEXT("/"));
    Poll();
}

void UCofateSimulation::EndPlay(const EEndPlayReason::Type Reason)
{
    if (Request)
    {
        Request->OnProcessRequestComplete().Unbind();
        Request->CancelRequest();
        Request.Reset();
    }
    Super::EndPlay(Reason);
}

void UCofateSimulation::Poll()
{
    if (Endpoint.IsEmpty() || Request.IsValid()) return;
    Request = FHttpModule::Get().CreateRequest();
    Request->SetURL(Endpoint + TEXT("/internal/unreal/") + WorldId + TEXT("/frame"));
    Request->SetVerb(TEXT("GET"));
    Request->SetHeader(TEXT("Authorization"), TEXT("Bearer ") + Credential);
    Request->SetTimeout(4.0f);
    Request->OnProcessRequestComplete().BindUObject(this, &UCofateSimulation::OnResponse);
    if (!Request->ProcessRequest()) Request.Reset();
}

void UCofateSimulation::OnResponse(FHttpRequestPtr Sent, FHttpResponsePtr Response, bool bSuccess)
{
    Request.Reset();
    if (!bSuccess || !Response.IsValid() || Response->GetResponseCode() != 200) return;
    FCofateRenderFrame Frame;
    if (!FCofateRenderFrame::Decode(Response->GetContentAsString(), WorldId, Frame) || Frame.Revision < Revision ||
        (!ExpectedSceneAssetId.IsEmpty() && ExpectedSceneAssetId != Frame.SceneAssetId)) return;
    SceneId = Frame.SceneAssetId;
    Rate = static_cast<float>(Frame.Rate);
    bRunning = Frame.bRunning;
    SimulatedSeconds = Frame.SimTime;
    LastFrameRealSeconds = FPlatformTime::Seconds();
    bConnected = true;
    const bool bNewFrame = Revision != Frame.Revision;
    Revision = Frame.Revision;
    if (!bNewFrame) return;

    TSet<FString> Active;
    for (const FCofateRenderResident& Resident : Frame.Residents)
    {
        const int32 Appearance = Resident.Performance.Appearance;
        TSubclassOf<AActor> Visual = ResidentVisuals.FindRef(Appearance);
        if (!Visual)
        {
            // Older presets and the current catalogue share the four assembled rigs.
            static constexpr int32 CompatibleRigs[] = {0, 4, 2, 5, 4, 5, 2, 5};
            if (Appearance >= 0 && Appearance < UE_ARRAY_COUNT(CompatibleRigs))
                Visual = ResidentVisuals.FindRef(CompatibleRigs[Appearance]);
        }
        if (!bDiagnosticFloor && !Visual && ResidentClass == ACofateCharacter::StaticClass())
        {
            if (!MissingVisualsReported.Contains(Resident.Performance.Appearance))
            {
                MissingVisualsReported.Add(Resident.Performance.Appearance);
                UE_LOG(LogTemp, Warning, TEXT("COFATE: scene %s has no runtime visual for appearance %d."),
                    *SceneId, Resident.Performance.Appearance);
            }
            continue;
        }
        ACofateCharacter* Character = Residents.FindRef(Resident.Id);
        const bool bSpawned = !IsValid(Character);
        if (bSpawned)
        {
            FActorSpawnParameters Spawn;
            Spawn.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
            Character = GetWorld()->SpawnActor<ACofateCharacter>(ResidentClass, Resident.Ground, FRotator(0, Resident.Yaw, 0), Spawn);
            if (!Character) continue;
            Residents.Add(Resident.Id, Character);
        }
        Character->SetNativeVisual(Visual);
        Character->SetDisplayName(Resident.Name, bDiagnosticFloor);
        Character->ApplyIntent(Resident.Ground, Resident.Yaw, Resident.Performance, bSpawned || !bRunning);
        Active.Add(Resident.Id);
    }
    for (auto It = Residents.CreateIterator(); It; ++It)
    {
        if (Active.Contains(It.Key())) continue;
        if (IsValid(It.Value())) It.Value()->Destroy();
        It.RemoveCurrent();
    }
}

void UCofateSimulation::TickComponent(float Delta, ELevelTick Kind, FActorComponentTickFunction* TickFunction)
{
    Super::TickComponent(Delta, Kind, TickFunction);
    PollTime += Delta;
    if (PollTime >= .25f) { PollTime = 0; Poll(); }
    bConnected = LastFrameRealSeconds >= 0 && FPlatformTime::Seconds() - LastFrameRealSeconds <= 5;
    const bool bPresentMovement = bRunning && bConnected;
    if (bPresentMovement) SimulatedSeconds += Delta * Rate;
    for (const auto& Pair : Residents)
    {
        if (IsValid(Pair.Value)) Pair.Value->AdvancePose(Delta, bPresentMovement);
    }
    SpeechAnchorTime += Delta;
    if (SpeechAnchorTime >= .066f)
    {
        SpeechAnchorTime = 0;
        SendSpeechAnchors();
    }
}

void UCofateSimulation::SendSpeechAnchors()
{
    if (!bConnected || !IPixelStreaming2Module::IsAvailable()) return;
    auto& PixelStreaming = IPixelStreaming2Module::Get();
    const auto Streamer = PixelStreaming.FindStreamer(PixelStreaming.GetDefaultStreamerID());
    APlayerController* Viewer = GetWorld()->GetFirstPlayerController();
    if (!Streamer || !Viewer || Streamer->GetConnectedPlayers().IsEmpty()) return;
    int32 Width = 0, Height = 0;
    Viewer->GetViewportSize(Width, Height);
    if (Width < 1 || Height < 1) return;
    TArray<TSharedPtr<FJsonValue>> Anchors;
    for (const auto& Pair : Residents)
    {
        FVector Head;
        FVector2D Screen;
        if (!IsValid(Pair.Value) || !Pair.Value->GetSpeechAnchor(Head) ||
            !Viewer->ProjectWorldLocationToScreen(Head, Screen) ||
            Screen.X < 0 || Screen.X > Width || Screen.Y < 0 || Screen.Y > Height) continue;
        auto Point = MakeShared<FJsonObject>();
        Point->SetStringField(TEXT("id"), Pair.Key);
        Point->SetNumberField(TEXT("x"), Screen.X / Width);
        Point->SetNumberField(TEXT("y"), Screen.Y / Height);
        Anchors.Add(MakeShared<FJsonValueObject>(Point));
    }
    auto Packet = MakeShared<FJsonObject>();
    Packet->SetStringField(TEXT("type"), TEXT("cofate-heads-v1"));
    Packet->SetStringField(TEXT("world"), WorldId);
    Packet->SetArrayField(TEXT("heads"), MoveTemp(Anchors));
    FString Json;
    FJsonSerializer::Serialize(Packet, TJsonWriterFactory<>::Create(&Json));
    Streamer->SendAllPlayersMessage(TEXT("Response"), Json);
}
