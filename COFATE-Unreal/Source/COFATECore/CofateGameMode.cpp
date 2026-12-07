#include "CofateGameMode.h"
#include "CofateCharacter.h"
#include "CofateCatalogueCapture.h"
#include "CofateSimulation.h"
#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/SceneComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "Engine/TextureCube.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerStart.h"
#include "HAL/PlatformMisc.h"
#include "HAL/IConsoleManager.h"
#include "InputCoreTypes.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "NavigationPath.h"
#include "NavigationSystem.h"
#include "Scalability.h"
#include "UObject/ConstructorHelpers.h"
#include "UObject/SoftObjectPath.h"

ACofateEnvironment::ACofateEnvironment()
{
    SetRootComponent(CreateDefaultSubobject<USceneComponent>(TEXT("Origin")));
    Floor = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Diagnostic floor"));
    Floor->SetupAttachment(RootComponent);
    Floor->SetCollisionProfileName(TEXT("BlockAll"));
    static ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube"));
    Floor->SetStaticMesh(Cube.Object);
    Key = CreateDefaultSubobject<UDirectionalLightComponent>(TEXT("Sun"));
    Key->SetupAttachment(RootComponent);
    Key->SetRelativeRotation(FRotator(-49, -34, 0));
    Key->SetMobility(EComponentMobility::Movable);
    Key->SetIntensity(3.4f);
    Sky = CreateDefaultSubobject<USkyLightComponent>(TEXT("Sky"));
    Sky->SetupAttachment(RootComponent);
    Sky->SetMobility(EComponentMobility::Movable);
    Sky->SetIntensity(1.0f);
    static ConstructorHelpers::FObjectFinder<UTextureCube> Daylight(TEXT(
        "/Engine/MapTemplates/Sky/DaylightAmbientCubemap.DaylightAmbientCubemap"));
    DaylightEnvironment = Daylight.Object;
}

void ACofateEnvironment::OnConstruction(const FTransform& Transform)
{
    Super::OnConstruction(Transform);
    Floor->SetRelativeLocation(FVector(0, 0, -10));
    Floor->SetRelativeScale3D(FVector(DepthMetres, WidthMetres, .2));
    Floor->SetVisibility(bShowDiagnosticFloor);
    Floor->SetCollisionEnabled(bShowDiagnosticFloor ? ECollisionEnabled::QueryAndPhysics : ECollisionEnabled::NoCollision);
}

void ACofateOrbitController::BeginPlay()
{
    Super::BeginPlay();
    if (!IsLocalController()) return;
    bLocalPreview = FParse::Param(FCommandLine::Get(), TEXT("CofateLocalPreview"));
    bShowMouseCursor = true;
    bEnableClickEvents = true;
    FInputModeGameAndUI Input;
    Input.SetHideCursorDuringCapture(false);
    Input.SetLockMouseToViewportBehavior(EMouseLockMode::DoNotLock);
    SetInputMode(Input);
    OrbitCamera = GetWorld()->SpawnActor<ACameraActor>();
    if (OrbitCamera)
    {
        for (TActorIterator<ACofateEnvironment> Room(GetWorld()); Room; ++Room)
        {
            if (Room->bShowDiagnosticFloor) continue;
            WorldExposureBias = Room->GetExposureBias();
            const float Span = FMath::Max(Room->WidthMetres, Room->DepthMetres) * 100;
            if (Room->SceneAssetId != TEXT("compact-loft-dorm"))
                Distance = FMath::Max(465.0f, Span * (Room->IsOutdoor() ? .95f : 1.36f));
            MaxDistance = FMath::Max(MaxDistance, Span * 2.6f);
            Focus.Z = FMath::Min(108.0f, Span * .14f);
            break;
        }
        OrbitCamera->GetCameraComponent()->SetFieldOfView(56.0f);
        FPostProcessSettings& Grade = OrbitCamera->GetCameraComponent()->PostProcessSettings;
        Grade.bOverride_AutoExposureMethod = true;
        Grade.AutoExposureMethod = AEM_Manual;
        Grade.bOverride_AutoExposureApplyPhysicalCameraExposure = true;
        Grade.AutoExposureApplyPhysicalCameraExposure = false;
        Grade.bOverride_AutoExposureBias = true;
        Grade.AutoExposureBias = WorldExposureBias;
        Grade.bOverride_BloomIntensity = true;
        Grade.BloomIntensity = .11f;
        SetViewTarget(OrbitCamera);
    }
}

void ACofateOrbitController::PlayerTick(float DeltaSeconds)
{
    Super::PlayerTick(DeltaSeconds);
    if (!OrbitCamera) return;
    float X = 0, Y = 0;
    GetInputMouseDelta(X, Y);
    const bool bWalkPreview = bLocalPreview && (IsInputKeyDown(EKeys::LeftShift) || IsInputKeyDown(EKeys::RightShift));
    if (bWalkPreview && WasInputKeyJustPressed(EKeys::LeftMouseButton)) RoutePreviewResident();
    if (bLocalPreview) AdvancePreviewResident(DeltaSeconds);
    if (!bWalkPreview && IsInputKeyDown(EKeys::LeftMouseButton))
    {
        Yaw += X * .30f;
        Pitch = FMath::Clamp(Pitch + Y * .24f, 12.0f, 84.0f);
    }
    if (IsInputKeyDown(EKeys::RightMouseButton))
    {
        Focus -= FRotationMatrix(FRotator(0, Yaw, 0)).GetScaledAxis(EAxis::Y) * X;
        Focus += FRotationMatrix(FRotator(0, Yaw, 0)).GetScaledAxis(EAxis::X) * Y;
    }
    if (WasInputKeyJustPressed(EKeys::MouseScrollUp)) Distance *= .90f;
    if (WasInputKeyJustPressed(EKeys::MouseScrollDown)) Distance *= 1.1f;
    if (!bCatalogueShot) Distance = FMath::Clamp(Distance, 190.0f, MaxDistance);
    const FVector Offset = FRotator(Pitch, Yaw, 0).Vector() * Distance;
    OrbitCamera->SetActorLocationAndRotation(Focus + Offset, (-Offset).Rotation());
}

void ACofateOrbitController::FrameCatalogueShot(const FVector& Target, float Radius, float Azimuth, float Elevation, bool bStudio)
{
    bCatalogueShot = true;
    if (OrbitCamera)
    {
        UCameraComponent* Camera = OrbitCamera->GetCameraComponent();
        Camera->bConstrainAspectRatio = false;
        Camera->PostProcessSettings.AutoExposureBias = bStudio ? -1.72f : WorldExposureBias;
    }
    Focus = Target;
    Distance = Radius;
    Yaw = Azimuth;
    Pitch = Elevation;
}

void ACofateOrbitController::RoutePreviewResident()
{
    FHitResult Hit;
    if (!GetHitResultUnderCursorByChannel(UEngineTypes::ConvertToTraceType(ECC_Visibility), false, Hit) ||
        Hit.ImpactNormal.Z < 0.9 || FMath::Abs(Hit.ImpactPoint.Z) > 10) return;

    ACofateCharacter* Closest = nullptr;
    double BestDistance = TNumericLimits<double>::Max();
    for (TActorIterator<ACofateCharacter> Resident(GetWorld()); Resident; ++Resident)
    {
        const double DistanceSquared = FVector::DistSquared2D(Resident->GetActorLocation(), Hit.ImpactPoint);
        if (DistanceSquared >= BestDistance) continue;
        Closest = *Resident;
        BestDistance = DistanceSquared;
    }
    if (!Closest) return;

    const FVector Start(Closest->GetActorLocation().X, Closest->GetActorLocation().Y, Hit.ImpactPoint.Z);
    const UNavigationPath* Route = UNavigationSystemV1::FindPathToLocationSynchronously(GetWorld(), Start, Hit.ImpactPoint);
    if (!Route || !Route->IsValid() || Route->IsPartial() || Route->PathPoints.Num() < 2) return;
    if (PreviewResident.IsValid() && PreviewResident.Get() != Closest)
    {
        ACofateCharacter* Previous = PreviewResident.Get();
        FCofatePerformance Idle;
        Idle.Action = TEXT("idle");
        const FVector Location = Previous->GetActorLocation();
        Previous->ApplyIntent(FVector(Location.X, Location.Y, Hit.ImpactPoint.Z),
            Previous->GetActorRotation().Yaw, Idle, false);
        Previous->AdvancePose(0.01f, true);
    }
    PreviewResident = Closest;
    PreviewPath = Route->PathPoints;
    for (FVector& Point : PreviewPath) Point.Z = Hit.ImpactPoint.Z;
    NextPreviewPoint = 1;
}

void ACofateOrbitController::AdvancePreviewResident(float DeltaSeconds)
{
    ACofateCharacter* Resident = PreviewResident.Get();
    if (!Resident || !PreviewPath.IsValidIndex(NextPreviewPoint)) return;
    const FVector Point = PreviewPath[NextPreviewPoint];
    const FVector Direction = Point - Resident->GetActorLocation();
    FCofatePerformance Intent;
    if (Direction.Size2D() > 3.0)
    {
        Intent.Action = TEXT("walk_to");
        Resident->ApplyIntent(Point, Direction.Rotation().Yaw, Intent, false);
    }
    else if (++NextPreviewPoint == PreviewPath.Num())
    {
        Intent.Action = TEXT("idle");
        const FVector Location = Resident->GetActorLocation();
        Resident->ApplyIntent(FVector(Location.X, Location.Y, Point.Z), Resident->GetActorRotation().Yaw, Intent, false);
    }
    Resident->AdvancePose(DeltaSeconds, true);
}

ACofateGameMode::ACofateGameMode()
{
    PlayerControllerClass = ACofateOrbitController::StaticClass();
    DefaultPawnClass = nullptr;
    Bridge = CreateDefaultSubobject<UCofateSimulation>(TEXT("World simulation bridge"));
}

void ACofateGameMode::InitGame(const FString& MapName, const FString& Options, FString& ErrorMessage)
{
    Super::InitGame(MapName, Options, ErrorMessage);
    if (!FParse::Param(FCommandLine::Get(), TEXT("CofateStreamBudget"))) return;

    Scalability::FQualityLevels Quality = Scalability::GetQualityLevels();
    Quality.ResolutionQuality = 84.0f;
    Quality.AntiAliasingQuality = FMath::Min(Quality.AntiAliasingQuality, 2);
    Quality.ShadowQuality = FMath::Min(Quality.ShadowQuality, 2);
    Quality.GlobalIlluminationQuality = FMath::Min(Quality.GlobalIlluminationQuality, 2);
    Quality.ReflectionQuality = FMath::Min(Quality.ReflectionQuality, 2);
    Scalability::SetQualityLevels(Quality);

    const auto Limit = [](const TCHAR* Name, int32 Value)
    {
        if (IConsoleVariable* Variable = IConsoleManager::Get().FindConsoleVariable(Name))
            Variable->Set(Value, ECVF_SetByGameOverride);
    };
    Limit(TEXT("t.MaxFPS"), 60);
    Limit(TEXT("r.Streaming.PoolSize"), 896);
    Limit(TEXT("r.Streaming.LimitPoolSizeToVRAM"), 1);
    UE_LOG(LogTemp, Display, TEXT("COFATE stream budget: 84%% scene resolution, 60 FPS cap, 896 MiB streaming pool"));
}

void ACofateGameMode::BeginPlay()
{
    Super::BeginPlay();
    if (GetWorld()->GetNetMode() == NM_DedicatedServer) return;
    FString ClassPath, SceneAssetId;
    const bool bNativeScene = FParse::Value(FCommandLine::Get(), TEXT("CofateScene="), SceneAssetId) && !SceneAssetId.IsEmpty();
    ACofateEnvironment* Environment = nullptr;
    for (TActorIterator<ACofateEnvironment> It(GetWorld()); It; ++It)
    {
        if (!It->bShowDiagnosticFloor && (!bNativeScene || It->SceneAssetId == SceneAssetId))
        {
            Environment = *It;
            break;
        }
    }
    TSubclassOf<ACofateEnvironment> EnvironmentClass;
    if (FParse::Value(FCommandLine::Get(), TEXT("CofateEnvironment="), ClassPath))
    {
        if (UClass* Loaded = FSoftClassPath(ClassPath).TryLoadClass<ACofateEnvironment>()) EnvironmentClass = Loaded;
    }
    if (!Environment && EnvironmentClass && !EnvironmentClass.GetDefaultObject()->bShowDiagnosticFloor)
    {
        Environment = GetWorld()->SpawnActor<ACofateEnvironment>(EnvironmentClass, FTransform::Identity);
    }
    if (!Environment && bNativeScene)
    {
        UE_LOG(LogTemp, Error, TEXT("COFATE: the native scene requires a cooked environment with its own floor and collisions."));
        FPlatformMisc::RequestExit(false);
        return;
    }
    if (!Environment)
    {
        Environment = GetWorld()->SpawnActor<ACofateEnvironment>(EnvironmentClass ? EnvironmentClass.Get() : ACofateEnvironment::StaticClass(), FTransform::Identity);
    }
    if (!Environment) return;
    // These imported meshes have validated raster LODs. Their Nanite representation
    // disappears on the reflected axis used to align the scene with navigation.
    static const TSet<FString> RasterScenes = {
        TEXT("data-center"), TEXT("family-dining"), TEXT("finance-office"),
        TEXT("home-bedroom"), TEXT("home-study"), TEXT("library")
    };
    if (RasterScenes.Contains(Environment->SceneAssetId))
    {
        for (TActorIterator<AStaticMeshActor> It(GetWorld()); It; ++It)
        {
            UStaticMeshComponent* Mesh = It->GetStaticMeshComponent();
            if (Mesh && !Mesh->bHiddenInGame) Mesh->SetForceDisableNanite(true);
        }
    }
    if (FCofateCatalogueCapture::Start(*Environment)) return;
    if (!Environment->SceneAssetId.IsEmpty())
    {
        if (UNavigationSystemV1* Navigation = FNavigationSystem::GetCurrent<UNavigationSystemV1>(GetWorld()))
        {
            Navigation->Build();
        }
    }
    if (FParse::Param(FCommandLine::Get(), TEXT("CofateLocalPreview")))
    {
        TArray<int32> Appearances;
        Environment->ResidentVisuals.GenerateKeyArray(Appearances);
        Appearances.Sort();
        for (TActorIterator<APlayerStart> Start(GetWorld()); Start; ++Start)
        {
            FString AppearanceTag = Start->PlayerStartTag.ToString();
            if (!AppearanceTag.RemoveFromStart(TEXT("CofateResident")) || !AppearanceTag.IsNumeric()) continue;
            const int32 Index = FCString::Atoi(*AppearanceTag);
            if (!Appearances.IsValidIndex(Index)) continue;
            const int32 Appearance = Appearances[Index];
            const TSubclassOf<AActor> Visual = Environment->ResidentVisuals.FindRef(Appearance);
            if (!Visual) continue;
            const FVector StartLocation = Start->GetActorLocation() + FVector(0, 0, ACofateCharacter::FloorClearance);
            ACofateCharacter* Resident = GetWorld()->SpawnActor<ACofateCharacter>(StartLocation, Start->GetActorRotation());
            if (!Resident) continue;
            Resident->SetNativeVisual(Visual);
            Resident->SetDisplayName(TEXT(""), false);
            UE_LOG(LogTemp, Display, TEXT("COFATE: local resident %d spawned with %s"), Appearance, *GetNameSafe(Visual.Get()));
        }
        return;
    }
    Bridge->Connect(*Environment, SceneAssetId);
}
