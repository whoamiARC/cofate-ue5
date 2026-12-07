#include "CofateCharacter.h"
#include "CofateLocomotionInstance.h"
#include "CofateWardrobe.h"
#include "Components/CapsuleComponent.h"
#include "Components/ChildActorComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/TextRenderComponent.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GroomAsset.h"
#include "GroomComponent.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "ProceduralMeshComponent.h"
#include "UObject/ConstructorHelpers.h"

namespace
{
void FillScalpSlot(AActor& Visual)
{
    TInlineComponentArray<UGroomComponent*> Grooms(&Visual);
    for (UGroomComponent* Hair : Grooms)
    {
        if (Hair->GetFName() != TEXT("Hair") || Hair->GroomAsset) continue;
        const bool bFringe = Visual.GetClass()->GetName().Contains(TEXT("Resident01"));
        const int32 Donor = bFringe ? 2 : 3;
        const int32 Resident = bFringe ? 1 : 4;
        const FString Folder = FString::Printf(TEXT("/Game/COFATE/Residents/MH_Resident%02d/Grooms/"), Donor);
        const FString Style = bFringe ? TEXT("Hair_M_SideSweptFringe") : TEXT("Hair_S_UpdoBuns");
        UGroomAsset* Groom = LoadObject<UGroomAsset>(nullptr, *(Folder + Style + TEXT(".") + Style));
        const FString BindingPath = FString::Printf(TEXT("/Game/COFATE/Residents/MH_Resident%02d/Grooms/GB_Resident%02d_Scalp.GB_Resident%02d_Scalp"),
            Resident, Resident, Resident);
        auto* Binding = LoadObject<UGroomBindingAsset>(nullptr, *BindingPath);
        if (!Groom || !Binding) return;
        Hair->UnregisterComponent();
        Hair->GroomAsset = Groom;
        Hair->BindingAsset = Binding;
        const TCHAR* Suffixes[] = {TEXT("_Hair"), TEXT("_Hair_Cards"), TEXT("_Hair_Helmet")};
        for (int32 Slot = 0; Slot < UE_ARRAY_COUNT(Suffixes); ++Slot)
        {
            const FString Name = TEXT("MI_WI_") + Style + Suffixes[Slot];
            Hair->SetMaterial(Slot, LoadObject<UMaterialInterface>(nullptr, *(Folder + Name + TEXT(".") + Name)));
        }
        Hair->PrecachePSOs();
        Hair->RegisterComponent();
        return;
    }
}
}

ACofateCharacter::ACofateCharacter()
{
    GetCapsuleComponent()->InitCapsuleSize(23.0f, 87.0f);
    GetCapsuleComponent()->SetCanEverAffectNavigation(false);
    GetCharacterMovement()->SetMovementMode(MOVE_None);
    bUseControllerRotationYaw = false;
    Label = CreateDefaultSubobject<UTextRenderComponent>(TEXT("Resident name"));
    Label->SetupAttachment(GetCapsuleComponent());
    Label->SetRelativeLocation(FVector(0, 0, 104));
    Label->SetHorizontalAlignment(EHTA_Center);
    Label->SetWorldSize(16);
    DiagnosticBody = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Diagnostic body"));
    DiagnosticBody->SetupAttachment(GetCapsuleComponent());
    DiagnosticBody->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    DiagnosticBody->SetRelativeScale3D(FVector(.4f, .4f, 1.65f));
    static ConstructorHelpers::FObjectFinder<UStaticMesh> Cylinder(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
    DiagnosticBody->SetStaticMesh(Cylinder.Object);
    NativeVisual = CreateDefaultSubobject<UChildActorComponent>(TEXT("Runtime resident"));
    NativeVisual->SetupAttachment(GetCapsuleComponent());
    NativeVisual->SetRelativeLocation(FVector(0, 0, -GetCapsuleComponent()->GetUnscaledCapsuleHalfHeight() - FloorClearance));
    Garment = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("Tailored clothes"));
    Garment->SetupAttachment(GetCapsuleComponent());
    Garment->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    Garment->SetCanEverAffectNavigation(false);
    static ConstructorHelpers::FObjectFinderOptional<UMaterialInterface> Fabric(TEXT("/Game/COFATE/Wardrobe/M_Fabric.M_Fabric"));
    Garment->SetMaterial(0, Fabric.Get());
    Handheld = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Handheld item"));
    Handheld->SetupAttachment(GetCapsuleComponent());
    Handheld->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    Handheld->SetCanEverAffectNavigation(false);
    Handheld->SetVisibility(false);
    static ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube"));
    PocketPropBox = Cube.Object;
    PocketPropBottle = Cylinder.Object;
}

void ACofateCharacter::RefreshWardrobe()
{
    if (!AnimatedBody || !Garment->GetMaterial(0)) return;
    UpdateCofateWardrobe(*Garment, *AnimatedBody, Performance.Outfit, Performance.Appearance,
        WardrobeVariation);
    const FName Action(*Performance.Action);
    const bool bPhone = Action == TEXT("using_phone");
    const bool bDrink = Action == TEXT("drinking");
    const bool bHolding = (bPhone || bDrink || Action == TEXT("eating")) && PresentationSpeed < 9 &&
        IsAtFurniture() && AnimatedBody->GetBoneIndex(TEXT("middle_01_r")) != INDEX_NONE;
    if (bHolding)
    {
        const FVector Wrist = AnimatedBody->GetBoneLocation(TEXT("hand_r"));
        const FVector Knuckle = AnimatedBody->GetBoneLocation(TEXT("middle_01_r"));
        const FVector AcrossPalm = AnimatedBody->GetBoneLocation(TEXT("index_01_r")) -
            AnimatedBody->GetBoneLocation(TEXT("pinky_01_r"));
        const FVector Along = (Knuckle - Wrist).GetSafeNormal();
        const FRotator Rotation = bDrink ? FRotationMatrix::MakeFromZX(Along, AcrossPalm).Rotator() :
            FRotationMatrix::MakeFromXY(Along, AcrossPalm).Rotator();
        Handheld->SetWorldLocationAndRotation(Knuckle + Along * 2 + Rotation.RotateVector(FVector(0, 0, 1.6)), Rotation);
        if (HeldAction != Action)
        {
            HeldAction = Action;
            Handheld->SetStaticMesh(bDrink ? PocketPropBottle.Get() : PocketPropBox.Get());
            Handheld->SetRelativeScale3D(bPhone ? FVector(.143, .072, .009) :
                bDrink ? FVector(.059, .059, .157) : FVector(.070, .055, .026));
            if (auto* Material = Handheld->CreateDynamicMaterialInstance(0)) Material->SetVectorParameterValue(TEXT("Color"),
                bPhone ? FLinearColor(.022, .034, .047) : bDrink ? FLinearColor(.12, .31, .30) : FLinearColor(.36, .21, .10));
        }
    }
    if (Handheld->IsVisible() != bHolding) Handheld->SetVisibility(bHolding);
}

bool ACofateCharacter::GetSpeechAnchor(FVector& Anchor) const
{
    if (!AnimatedBody || AnimatedBody->GetBoneIndex(TEXT("head")) == INDEX_NONE) return false;
    Anchor = AnimatedBody->GetBoneLocation(TEXT("head")) + FVector(0, 0, 23);
    return true;
}

void ACofateCharacter::SetDisplayName(const FString& Name, bool bDiagnostic)
{
    Label->SetText(FText::FromString(Name));
    WardrobeVariation = GetTypeHash(Name);
    DiagnosticBody->SetVisibility(bDiagnostic && GetMesh()->GetSkeletalMeshAsset() == nullptr);
    Label->SetVisibility(bDiagnostic);
}

bool ACofateCharacter::HasScalpHair() const
{
    const AActor* Visual = NativeVisual->GetChildActor();
    if (!Visual) return false;
    TInlineComponentArray<UGroomComponent*> Grooms(Visual);
    return Grooms.ContainsByPredicate([](const UGroomComponent* Part)
    {
        return Part->GroomAsset && Part->GroomAsset->GetName().StartsWith(TEXT("Hair_")) && Part->IsVisible();
    });
}

void ACofateCharacter::UseStudioLighting()
{
    if (AActor* Visual = NativeVisual->GetChildActor())
    {
        TInlineComponentArray<UPrimitiveComponent*> Parts(Visual);
        for (UPrimitiveComponent* Part : Parts) Part->SetLightingChannels(false, true, false);
    }
    Garment->SetLightingChannels(false, true, false);
}

void ACofateCharacter::SetNativeVisual(TSubclassOf<AActor> VisualClass)
{
    if (NativeVisual->GetChildActorClass() == VisualClass) return;
    if (AnimatedBody) AnimatedBody->UnregisterOnBoneTransformsFinalizedDelegate(WardrobePoseHandle);
    AnimatedBody = nullptr;
    Handheld->SetVisibility(false);
    Garment->ClearAllMeshSections();
    NativeVisual->SetRelativeRotation(FRotator::ZeroRotator);
    NativeVisual->SetChildActorClass(VisualClass);
    if (AActor* Visual = NativeVisual->GetChildActor())
    {
        Visual->SetActorEnableCollision(false);
        FillScalpSlot(*Visual);
        TInlineComponentArray<UPrimitiveComponent*> Components(Visual);
        for (UPrimitiveComponent* Component : Components) Component->SetCanEverAffectNavigation(false);
        TInlineComponentArray<USkeletalMeshComponent*> Meshes(Visual);
        const UCofateLocomotionInstance* Locomotion = GetDefault<UCofateLocomotionInstance>();
        for (USkeletalMeshComponent* Body : Meshes)
        {
            const USkeletalMesh* Asset = Body->GetSkeletalMeshAsset();
            if (Body->GetFName() == TEXT("Body") && Asset &&
                Locomotion->Supports(*Asset))
            {
                // Align the recorded stride axis with the capsule's forward axis.
                const FVector MeshStride = Locomotion->GetWalkDisplacement();
                const FVector WorldStride = Body->GetComponentTransform().TransformVectorNoScale(MeshStride);
                const float StrideYaw = GetActorTransform().InverseTransformVectorNoScale(WorldStride).Rotation().Yaw;
                NativeVisual->SetRelativeRotation(FRotator(0, -StrideYaw, 0));
                Body->SetAnimInstanceClass(UCofateLocomotionInstance::StaticClass());
                Body->VisibilityBasedAnimTickOption = EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones;
                AnimatedBody = Body;
                if (Garment->GetMaterial(0))
                {
                    for (USkeletalMeshComponent* Part : Meshes)
                    {
                        const USkeletalMesh* PartMesh = Part->GetSkeletalMeshAsset();
                        if (PartMesh && PartMesh->GetName().EndsWith(TEXT("_Outfits"))) Part->SetVisibility(false);
                    }
                    WardrobePoseHandle = Body->RegisterOnBoneTransformsFinalizedDelegate(
                        FOnBoneTransformsFinalizedMultiCast::FDelegate::CreateUObject(this, &ACofateCharacter::RefreshWardrobe));
                }
                break;
            }
        }
    }
}

void ACofateCharacter::ApplyIntent(const FVector& Floor, float Yaw, const FCofatePerformance& Intent, bool bSnap)
{
    const bool bLeftBed = Performance.bHasBed && !Intent.bHasBed;
    const bool bLeftChair = Performance.bHasSeat && !Intent.bHasSeat;
    if (!bSnap && (bLeftBed || bLeftChair))
    {
        DismountRemaining = bLeftBed ? (Performance.bHasLadder ? 3.1f : 1.35f) : .8f;
    }
    const FVector Ground = Intent.bHasTransfer ? Intent.Transfer : Floor;
    Target = Ground + FVector(0, 0, GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + FloorClearance);
    TargetYaw = Yaw;
    bSnapPose = bSnap;
    const bool bChanged = Performance.Action != Intent.Action || Performance.Posture != Intent.Posture ||
        Performance.Emotion != Intent.Emotion || Performance.Appearance != Intent.Appearance ||
        Performance.Outfit != Intent.Outfit || Performance.GazeTarget != Intent.GazeTarget ||
        Performance.bHasSeat != Intent.bHasSeat || Performance.Seat != Intent.Seat;
    Performance = Intent;
    if (bChanged) OnPerformanceChanged(Performance);
    if (bSnap)
    {
        DismountRemaining = 0;
        RequestedSpeed = 0;
        PresentationSpeed = 0;
        SetActorLocationAndRotation(Target, FRotator(0, TargetYaw, 0), false, nullptr, ETeleportType::TeleportPhysics);
    }
}

void ACofateCharacter::AdvancePose(float Step, bool bRunning)
{
    bPresentationPaused = !bRunning;
    if (!bRunning)
    {
        RequestedSpeed = 0;
        PresentationSpeed = 0;
        return;
    }
    if (Step <= UE_SMALL_NUMBER) return;
    const float Delta = FMath::Min(Step, 0.1f);
    if (DismountRemaining > 0)
    {
        DismountRemaining = FMath::Max(0.0f, DismountRemaining - Delta);
        RequestedSpeed = 0;
        PresentationSpeed = 0;
        return;
    }
    const FVector Start = GetActorLocation();
    const FVector Offset = Target - Start;
    const float Distance = Offset.Size2D();
    const bool bMoving = Distance > 0.25f;
    const FVector Direction = Offset.GetSafeNormal2D();
    const FRotator Facing(0, bMoving ? Direction.Rotation().Yaw : TargetYaw, 0);
    SetActorRotation(FMath::RInterpConstantTo(GetActorRotation(), Facing, Delta, 315.0f));
    if (!bMoving)
    {
        RequestedSpeed = 0;
        PresentationSpeed = 0;
        return;
    }

    constexpr float Acceleration = 440.0f;
    constexpr float SpeedLimit = 170.0f;
    const float Alignment = FVector::DotProduct(GetActorForwardVector(), Direction);
    const float DesiredSpeed = FMath::Min(SpeedLimit, FMath::Sqrt(2.0f * Acceleration * Distance)) *
        FMath::SmoothStep(0.25f, 0.9f, Alignment);
    RequestedSpeed = FMath::FInterpConstantTo(RequestedSpeed, DesiredSpeed, Delta, Acceleration);
    const float Fraction = FMath::Min(RequestedSpeed * Delta / Distance, 1.0f);
    FHitResult Hit;
    SetActorLocation(Start + Offset * Fraction, true, &Hit);
    PresentationSpeed = (GetActorLocation() - Start).Size2D() / Delta;
    if (Hit.bBlockingHit) RequestedSpeed = PresentationSpeed;
}
