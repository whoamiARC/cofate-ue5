#include "CofateCatalogueCapture.h"
#include "CofateCharacter.h"
#include "CofateGameMode.h"
#include "Components/RectLightComponent.h"
#include "Dom/JsonObject.h"
#include "Engine/RectLight.h"
#include "HAL/FileManager.h"
#include "HAL/PlatformMisc.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "ProceduralMeshComponent.h"
#include "Serialization/JsonSerializer.h"
#include "TimerManager.h"
#include "UnrealClient.h"

namespace
{
struct FShot
{
    FString Scene;
    FString Map;
    FString File;
    FString Outfit;
    int32 Appearance = 0;
    bool bPortrait = false;
};

TArray<FShot> Shots;
FString Output;
int32 ShotIndex = 0;
TWeakObjectPtr<ACofateCharacter> Model;

void QueueShot(ACofateEnvironment& Environment);

void BuildStudio(ACofateCharacter& Subject, const FVector& Floor)
{
    auto* Background = NewObject<UProceduralMeshComponent>(&Subject, TEXT("Portrait studio backdrop"));
    Background->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    Background->SetCastShadow(false);
    const FVector Offset = Floor - Subject.GetActorLocation();
    TArray<FVector> Vertices;
    TArray<FLinearColor> Colors;
    for (const FVector& Point : {FVector(500, -500, -1), FVector(500, 500, -1), FVector(-190, -500, -1),
        FVector(-190, 500, -1), FVector(-240, -500, 45), FVector(-240, 500, 45),
        FVector(-240, -500, 240), FVector(-240, 500, 240), FVector(-240, -500, 620), FVector(-240, 500, 620)})
    {
        Vertices.Add(Offset + Point);
        Colors.Add(FLinearColor::FromSRGBColor(Point.Z > 240 ? FColor(170, 177, 178) :
            Point.Z > 20 ? FColor(132, 147, 153) : FColor(106, 125, 135)));
    }
    TArray<int32> Triangles;
    for (int32 I = 0; I < 8; I += 2) Triangles.Append({I, I + 2, I + 1, I + 1, I + 2, I + 3});
    Background->SetupAttachment(Subject.GetRootComponent());
    Background->SetMaterial(0, LoadObject<UMaterialInterface>(nullptr, TEXT(
        "/Game/COFATE/Wardrobe/M_PortraitBackdrop.M_PortraitBackdrop")));
    Background->RegisterComponent();
    Background->CreateMeshSection_LinearColor(0, Vertices, Triangles, {}, {}, Colors, {}, false, false);
    // The stage stays in place when the subject turns between photos.
    Background->DetachFromComponent(FDetachmentTransformRules::KeepWorldTransform);
}

void RunShot(ACofateEnvironment& Environment)
{
    UWorld* World = Environment.GetWorld();
    const FShot& Shot = Shots[ShotIndex];
    auto* Camera = Cast<ACofateOrbitController>(World->GetFirstPlayerController());
    if (!Camera)
    {
        UE_LOG(LogTemp, Error, TEXT("COFATE catalogue requires a local camera"));
        FPlatformMisc::RequestExitWithStatus(false, 1);
        return;
    }
    if (Shot.Outfit.IsEmpty())
    {
        const float Span = 100 * FMath::Max(Environment.WidthMetres, Environment.DepthMetres);
        Camera->FrameCatalogueShot(FVector(0, 0, FMath::Min(95.0f, .13f * Span)),
            FMath::Max(660.0f, Span * 1.93f), 56, 40);
    }
    else
    {
        const FVector Stage(0, 0, 1300);
        if (!Model.IsValid())
        {
            Model = World->SpawnActor<ACofateCharacter>(Stage + FVector(0, 0, 89), FRotator::ZeroRotator);
            if (!Model.IsValid())
            {
                FPlatformMisc::RequestExitWithStatus(false, 1);
                return;
            }
            BuildStudio(*Model, Stage);
            const FVector Focus = Stage + FVector(0, 0, 125);
            const FVector LampOffsets[] = {FVector(155, -130, 116), FVector(155, 145, 68), FVector(-72, -10, 155)};
            const float Intensities[] = {510, 290, 310};
            for (int32 Index = 0; Index < UE_ARRAY_COUNT(LampOffsets); ++Index)
            {
                ARectLight* Lamp = World->SpawnActor<ARectLight>(Focus + LampOffsets[Index], (-LampOffsets[Index]).Rotation());
                if (!Lamp) continue;
                auto* Light = CastChecked<URectLightComponent>(Lamp->GetLightComponent());
                Light->SetLightingChannels(false, true, false);
                Light->SetIntensityUnits(ELightUnits::Lumens);
                Light->SetIntensity(Intensities[Index]);
                Light->SetSourceWidth(90);
                Light->SetSourceHeight(108);
                Light->SetAttenuationRadius(675);
                Light->SetLightColor(Index == 1 ? FLinearColor(.85, .92, 1) : FLinearColor(1, .95, .90));
            }
        }
        const auto Visual = Environment.ResidentVisuals.FindRef(Shot.Appearance);
        if (!Model.IsValid() || !Visual)
        {
            UE_LOG(LogTemp, Error, TEXT("COFATE catalogue could not bind appearance %d"), Shot.Appearance);
            FPlatformMisc::RequestExitWithStatus(false, 1);
            return;
        }
        Model->SetNativeVisual(Visual);
        if (!Model->HasScalpHair())
        {
            UE_LOG(LogTemp, Error, TEXT("COFATE catalogue missing scalp hair for appearance %d"), Shot.Appearance);
            FPlatformMisc::RequestExitWithStatus(false, 1);
            return;
        }
        Model->UseStudioLighting();
        Model->SetDisplayName(Shot.Outfit, false);
        FCofatePerformance Intent;
        Intent.Appearance = Shot.Appearance;
        Intent.Outfit = Shot.Outfit;
        Intent.Action = TEXT("idle");
        static constexpr float Angles[] = {7, -4, -11, 2, -4, 10, -14, 6};
        const float Angle = Angles[FMath::Clamp(Shot.Appearance, 0, UE_ARRAY_COUNT(Angles) - 1)];
        Model->ApplyIntent(Stage, Angle, Intent, true);
        Camera->FrameCatalogueShot(Stage + FVector(0, 0, Shot.bPortrait ? 160 : 96),
            Shot.bPortrait ? 121 : 380, Shot.bPortrait ? 9 : 18, Shot.bPortrait ? 2 : 4, true);
    }
    FTimerHandle Settle;
    World->GetTimerManager().SetTimer(Settle, FTimerDelegate::CreateWeakLambda(&Environment, [&Environment]
    {
        const FString File = Output / (Shots[ShotIndex].File + TEXT(".png"));
        FScreenshotRequest::RequestScreenshot(File, false, false);
        FTimerHandle Save;
        Environment.GetWorld()->GetTimerManager().SetTimer(Save, FTimerDelegate::CreateWeakLambda(&Environment, [&Environment, File]
        {
            if (!IFileManager::Get().FileExists(*File))
            {
                UE_LOG(LogTemp, Error, TEXT("COFATE catalogue screenshot missing: %s"), *File);
                FPlatformMisc::RequestExitWithStatus(false, 1);
                return;
            }
            UE_LOG(LogTemp, Display, TEXT("COFATE_CATALOGUE_CAPTURED %s"), *File);
            ++ShotIndex;
            QueueShot(Environment);
        }), .55f, false);
    }), Shot.Outfit.IsEmpty() ? 2.8f : 1.15f, false);
}

void QueueShot(ACofateEnvironment& Environment)
{
    if (!Shots.IsValidIndex(ShotIndex))
    {
        FPlatformMisc::RequestExit(false);
        return;
    }
    const FShot& Shot = Shots[ShotIndex];
    if (Shot.Scene != Environment.SceneAssetId)
    {
        Model.Reset();
        UGameplayStatics::OpenLevel(&Environment, FName(*Shot.Map));
        return;
    }
    RunShot(Environment);
}
}

bool FCofateCatalogueCapture::Start(ACofateEnvironment& Environment)
{
    FString Manifest;
    if (!FParse::Value(FCommandLine::Get(), TEXT("CofateCapture="), Manifest)) return false;
    if (Shots.IsEmpty())
    {
        FString Contents;
        TSharedPtr<FJsonObject> Data;
        const TArray<TSharedPtr<FJsonValue>>* Rows = nullptr;
        if (!FFileHelper::LoadFileToString(Contents, *Manifest) ||
            !FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Contents), Data) || !Data ||
            !Data->TryGetArrayField(TEXT("shots"), Rows) || Rows->IsEmpty() ||
            !Data->TryGetStringField(TEXT("output"), Output) || FPaths::IsRelative(Output))
        {
            FPlatformMisc::RequestExitWithStatus(false, 1);
            return true;
        }
        IFileManager::Get().MakeDirectory(*Output, true);
        for (const auto& Row : *Rows)
        {
            const auto& Object = Row->AsObject();
            FShot Shot;
            if (!Object || !Object->TryGetStringField(TEXT("scene"), Shot.Scene) ||
                !Object->TryGetStringField(TEXT("map"), Shot.Map) ||
                !Object->TryGetStringField(TEXT("file"), Shot.File) || FPaths::GetCleanFilename(Shot.File) != Shot.File)
            {
                FPlatformMisc::RequestExitWithStatus(false, 1);
                return true;
            }
            Object->TryGetStringField(TEXT("outfit"), Shot.Outfit);
            Object->TryGetNumberField(TEXT("appearance"), Shot.Appearance);
            Object->TryGetBoolField(TEXT("portrait"), Shot.bPortrait);
            Shots.Add(MoveTemp(Shot));
        }
    }
    FTimerHandle Ready;
    Environment.GetWorld()->GetTimerManager().SetTimer(Ready, FTimerDelegate::CreateWeakLambda(&Environment, [&Environment]
    {
        QueueShot(Environment);
    }), .8f, false);
    return true;
}
