#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "CofateCharacter.generated.h"

class UTextRenderComponent;
class UStaticMeshComponent;

USTRUCT(BlueprintType)
struct FCofatePerformance
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly) FString Action;
    UPROPERTY(BlueprintReadOnly) FString Posture;
    UPROPERTY(BlueprintReadOnly) FString Emotion;
    UPROPERTY(BlueprintReadOnly) FString Outfit;
    UPROPERTY(BlueprintReadOnly) FString GazeTarget;
    UPROPERTY(BlueprintReadOnly) int32 Appearance = 0;
    UPROPERTY(BlueprintReadOnly) bool bHasSeat = false;
    UPROPERTY(BlueprintReadOnly) FVector Seat = FVector::ZeroVector;
    UPROPERTY(BlueprintReadOnly) bool bHasBed = false;
    UPROPERTY(BlueprintReadOnly) FVector Bed = FVector::ZeroVector;
    UPROPERTY(BlueprintReadOnly) bool bHasLadder = false;
    UPROPERTY(BlueprintReadOnly) FVector Ladder = FVector::ZeroVector;
    UPROPERTY(BlueprintReadOnly) float LadderYaw = 0;
    UPROPERTY(BlueprintReadOnly) bool bHasTransfer = false;
    UPROPERTY(BlueprintReadOnly) FVector Transfer = FVector::ZeroVector;
    UPROPERTY(BlueprintReadOnly) bool bHasHandContact = false;
    UPROPERTY(BlueprintReadOnly) FVector HandContact = FVector::ZeroVector;
    UPROPERTY(BlueprintReadOnly) bool bHasLookPoint = false;
    UPROPERTY(BlueprintReadOnly) FVector LookPoint = FVector::ZeroVector;
};

UCLASS(Blueprintable)
class COFATECORE_API ACofateCharacter : public ACharacter
{
    GENERATED_BODY()

public:
    static constexpr float FloorClearance = 2.0f;
    ACofateCharacter();
    void ApplyIntent(const FVector& Floor, float Yaw, const FCofatePerformance& Intent, bool bSnap);
    void AdvancePose(float Step, bool bRunning);
    void SetDisplayName(const FString& Name, bool bDiagnostic);
    void SetNativeVisual(TSubclassOf<AActor> VisualClass);
    bool HasScalpHair() const;
    void UseStudioLighting();
    bool GetSpeechAnchor(FVector& Anchor) const;
    float GetPresentationSpeed() const { return PresentationSpeed; }
    bool IsPresentationPaused() const { return bPresentationPaused; }
    bool IsAtFurniture() const { return FVector::DistSquared2D(GetActorLocation(), Target) < 100; }
    bool ShouldSnapPose() const { return bSnapPose; }
    float GetIntentYaw() const { return TargetYaw; }
    uint32 GetAppearanceSeed() const { return WardrobeVariation; }

    UPROPERTY(BlueprintReadOnly, Category="COFATE") FCofatePerformance Performance;
    UFUNCTION(BlueprintImplementableEvent, Category="COFATE") void OnPerformanceChanged(const FCofatePerformance& Intent);

private:
    void RefreshWardrobe();
    UPROPERTY() TObjectPtr<UTextRenderComponent> Label;
    UPROPERTY() TObjectPtr<UStaticMeshComponent> DiagnosticBody;
    UPROPERTY() TObjectPtr<class UChildActorComponent> NativeVisual;
    UPROPERTY() TObjectPtr<class UProceduralMeshComponent> Garment;
    UPROPERTY() TObjectPtr<USkeletalMeshComponent> AnimatedBody;
    UPROPERTY() TObjectPtr<UStaticMeshComponent> Handheld;
    UPROPERTY() TObjectPtr<UStaticMesh> PocketPropBox;
    UPROPERTY() TObjectPtr<UStaticMesh> PocketPropBottle;
    FName HeldAction;
    FVector Target = FVector::ZeroVector;
    float TargetYaw = 0;
    float RequestedSpeed = 0;
    float PresentationSpeed = 0;
    bool bPresentationPaused = false;
    bool bSnapPose = false;
    float DismountRemaining = 0;
    FDelegateHandle WardrobePoseHandle;
    uint32 WardrobeVariation = 0;
};
