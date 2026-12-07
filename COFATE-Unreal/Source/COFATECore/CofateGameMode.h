#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "GameFramework/GameModeBase.h"
#include "GameFramework/PlayerController.h"
#include "CofateGameMode.generated.h"

class ACofateCharacter;

UCLASS(Blueprintable)
class COFATECORE_API ACofateEnvironment : public AActor
{
    GENERATED_BODY()

public:
    ACofateEnvironment();
    virtual void OnConstruction(const FTransform& Transform) override;
    virtual void BeginPlay() override;
    bool IsOutdoor() const;
    float GetExposureBias() const;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category="Environment") float WidthMetres = 3.8f;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category="Environment") float DepthMetres = 5.6f;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category="Environment") bool bShowDiagnosticFloor = true;
    UPROPERTY(EditInstanceOnly, BlueprintReadOnly, Category="Environment") FString SceneAssetId;
    UPROPERTY(EditInstanceOnly, BlueprintReadOnly, Category="Environment") TMap<int32, TSubclassOf<AActor>> ResidentVisuals;

private:
    UPROPERTY() TObjectPtr<class UStaticMeshComponent> Floor;
    UPROPERTY() TObjectPtr<class UDirectionalLightComponent> Key;
    UPROPERTY() TObjectPtr<class USkyLightComponent> Sky;
    UPROPERTY() TObjectPtr<class UTextureCube> DaylightEnvironment;
};

UCLASS()
class COFATECORE_API ACofateOrbitController : public APlayerController
{
    GENERATED_BODY()

public:
    void FrameCatalogueShot(const FVector& Target, float Radius, float Azimuth, float Elevation, bool bStudio = false);

protected:
    virtual void BeginPlay() override;
    virtual void PlayerTick(float DeltaSeconds) override;

private:
    void RoutePreviewResident();
    void AdvancePreviewResident(float DeltaSeconds);

    UPROPERTY() TObjectPtr<class ACameraActor> OrbitCamera;
    TWeakObjectPtr<ACofateCharacter> PreviewResident;
    TArray<FVector> PreviewPath;
    int32 NextPreviewPoint = 0;
    bool bLocalPreview = false;
    bool bCatalogueShot = false;
    FVector Focus = FVector(0, 0, 108);
    float Distance = 745;
    float MaxDistance = 5200;
    float WorldExposureBias = -0.6f;
    float Yaw = 66;
    float Pitch = 40;
};

UCLASS()
class COFATECORE_API ACofateGameMode : public AGameModeBase
{
    GENERATED_BODY()

public:
    ACofateGameMode();
    virtual void InitGame(const FString& MapName, const FString& Options, FString& ErrorMessage) override;
    virtual void BeginPlay() override;

private:
    UPROPERTY() TObjectPtr<class UCofateSimulation> Bridge;
};
