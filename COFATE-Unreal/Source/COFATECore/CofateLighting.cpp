#include "CofateGameMode.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/RectLightComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Engine/DirectionalLight.h"
#include "Engine/RectLight.h"
#include "EngineUtils.h"
#include "Materials/MaterialInterface.h"
#include "ProceduralMeshComponent.h"

namespace
{
bool IsEnclosed(const FString& Scene)
{
    static const TSet<FString> Rooms = {TEXT("data-center"), TEXT("metro-station"),
        TEXT("production-studio"), TEXT("lecture-theatre")};
    return Rooms.Contains(Scene);
}

void AddSurroundingGround(ACofateEnvironment& Room)
{
    // Keep the visual city ground just below the model's threshold. The authored
    // navigation and collision keep residents inside the simulation area.
    auto* Ground = NewObject<UProceduralMeshComponent>(&Room, TEXT("Surrounding terrain"));
    Ground->SetupAttachment(Room.GetRootComponent());
    Ground->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    Ground->SetCanEverAffectNavigation(false);
    Ground->SetCastShadow(false);
    Ground->SetMaterial(0, LoadObject<UMaterialInterface>(nullptr,
        TEXT("/Game/COFATE/Wardrobe/M_Fabric.M_Fabric")));
    Ground->RegisterComponent();

    const double X = Room.DepthMetres * 50;
    const double Y = Room.WidthMetres * 50;
    constexpr double Horizon = 14800;
    const TArray<FVector> Vertices = {{-X, -Y, -1.4}, {-X, Y, -1.4}, {X, Y, -1.4}, {X, -Y, -1.4},
        {-Horizon, -Horizon, -4}, {-Horizon, Horizon, -4},
        {Horizon, Horizon, -4}, {Horizon, -Horizon, -4}};
    TArray<int32> Indices;
    for (int32 Side = 0; Side < 4; ++Side)
    {
        const int32 Next = (Side + 1) % 4;
        Indices.Append({Side, Side + 4, Next, Next, Side + 4, Next + 4});
    }
    TArray<FVector> Normals;
    Normals.Init(FVector::UpVector, Vertices.Num());
    TArray<FLinearColor> Colors;
    Colors.Init(FLinearColor::FromSRGBColor(FColor(141, 144, 132)), Vertices.Num());
    for (int32 Index = 4; Index < Colors.Num(); ++Index)
        Colors[Index] = FLinearColor::FromSRGBColor(FColor(155, 168, 158));
    Ground->CreateMeshSection_LinearColor(0, Vertices, Indices, Normals, {}, Colors, {}, false, false);
}

void AddSkyBounce(UWorld& World, const FRotator& Angle, float Strength, const FColor& Tint)
{
    ADirectionalLight* Bounce = World.SpawnActor<ADirectionalLight>(FVector::ZeroVector, Angle);
    if (!Bounce) return;
    UDirectionalLightComponent* Light = CastChecked<UDirectionalLightComponent>(Bounce->GetLightComponent());
    Light->SetMobility(EComponentMobility::Movable);
    Light->SetIntensity(Strength);
    Light->SetLightColor(FLinearColor::FromSRGBColor(Tint));
    Light->SetCastShadows(false);
    Light->SetSpecularScale(.12f);
    Light->SetIndirectLightingIntensity(0);
    Light->SetAtmosphereSunLight(false);
}

void SpreadCeilingLight(ACofateEnvironment& Room)
{
    UWorld& World = *Room.GetWorld();
    for (TActorIterator<ARectLight> Light(&World); Light; ++Light)
    {
        auto* Central = CastChecked<URectLightComponent>(Light->GetLightComponent());
        Central->SetIntensity(Central->Intensity * .53f);
    }

    const float HalfRow = Room.DepthMetres * 25;
    for (const float X : {-HalfRow, HalfRow})
    {
        auto* Panel = World.SpawnActor<ARectLight>(FVector(X, Room.WidthMetres * 8, 290), FRotator(-90, 0, 0));
        if (!Panel) continue;
        auto* Light = CastChecked<URectLightComponent>(Panel->GetLightComponent());
        Light->SetMobility(EComponentMobility::Movable);
        Light->SetIntensityUnits(ELightUnits::Lumens);
        Light->SetIntensity(108);
        Light->SetSourceWidth(FMath::Clamp(Room.WidthMetres * 19, 100.0f, 350.0f));
        Light->SetSourceHeight(FMath::Clamp(Room.DepthMetres * 19, 95.0f, 350.0f));
        Light->SetAttenuationRadius(FMath::Max(Room.WidthMetres, Room.DepthMetres) * 72 + 260);
        Light->SetLightColor(FLinearColor(1.f, .97f, .93f));
        Light->SetCastShadows(false);
        Light->SetIndirectLightingIntensity(.45f);
    }
}
}

bool ACofateEnvironment::IsOutdoor() const
{
    static const TSet<FString> Sites = {TEXT("campus-square"), TEXT("civic-square"), TEXT("housing-block"),
        TEXT("industrial-park"), TEXT("market-street"), TEXT("pocket-plaza"), TEXT("transit-stop"), TEXT("urban-garden")};
    return Sites.Contains(SceneAssetId);
}

float ACofateEnvironment::GetExposureBias() const
{
    if (IsOutdoor()) return -.25f;
    if (SceneAssetId == TEXT("compact-loft-dorm")) return -1.05f;
    return IsEnclosed(SceneAssetId) ? -.54f : -.82f;
}

void ACofateEnvironment::BeginPlay()
{
    Super::BeginPlay();
    if (bShowDiagnosticFloor || GetNetMode() == NM_DedicatedServer) return;
    const bool bOutdoor = IsOutdoor();
    const bool bEnclosed = IsEnclosed(SceneAssetId);

    Sky->SetRealTimeCapture(false);
    Sky->SourceType = SLS_SpecifiedCubemap;
    Sky->SetCubemap(DaylightEnvironment);
    Sky->SetLowerHemisphereColor(FLinearColor(.12f, .13f, .14f));
    Sky->SetIntensity(bOutdoor ? 1.05f : bEnclosed ? .18f : .36f);

    Key->SetLightSourceAngle(bOutdoor ? 4.0f : 2.8f);
    Key->SetLightSourceSoftAngle(bOutdoor ? 1.2f : .8f);
    if (bOutdoor)
    {
        Key->SetRelativeRotation(FRotator(-63, -34, 0));
        Key->SetIntensity(2.65f);
        Key->SetLightColor(FLinearColor::FromSRGBColor(FColor(255, 245, 230)));
        Key->SetAtmosphereSunLight(true);
        auto* Atmosphere = NewObject<USkyAtmosphereComponent>(this, TEXT("Daylight atmosphere"));
        Atmosphere->SetupAttachment(GetRootComponent());
        Atmosphere->RegisterComponent();
        AddSurroundingGround(*this);
    }
    else if (bEnclosed)
    {
        Key->SetIntensity(.22f);
        SpreadCeilingLight(*this);
    }
    AddSkyBounce(*GetWorld(), FRotator(-32, 145, 0), bOutdoor ? .93f : .34f, FColor(213, 231, 255));
    AddSkyBounce(*GetWorld(), FRotator(-27, 49, 0), bOutdoor ? .58f : .23f, FColor(252, 239, 221));
}
