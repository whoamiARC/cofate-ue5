#include "CofateLocomotionInstance.h"
#include "CofateCharacter.h"
#include "CofateFurniturePose.h"
#include "Animation/AnimationPoseData.h"
#include "Animation/AnimInstanceProxy.h"
#include "Animation/AnimSequence.h"
#include "AnimationRuntime.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "UObject/ConstructorHelpers.h"

struct FCofateLocomotionProxy : FAnimInstanceProxy
{
    explicit FCofateLocomotionProxy(UCofateLocomotionInstance& Instance)
        : FAnimInstanceProxy(&Instance), Idle(Instance.Idle.Get()), Walk(Instance.Walk.Get())
    {
        if (Walk && Walk->GetPlayLength() > 0)
        {
            StrideSpeed = Instance.GetWalkDisplacement().Size2D() / Walk->GetPlayLength();
        }
    }

    virtual void PreUpdate(UAnimInstance* Instance, float DeltaSeconds) override
    {
        FAnimInstanceProxy::PreUpdate(Instance, DeltaSeconds);
        const AActor* Visual = Instance->GetSkelMeshComponent()->GetOwner();
        const ACofateCharacter* Resident = Visual ? Cast<ACofateCharacter>(Visual->GetParentActor()) : nullptr;
        Speed = Resident ? Resident->GetPresentationSpeed() : 0;
        bPaused = Resident && Resident->IsPresentationPaused();
        if (Resident)
        {
            const FCofatePerformance& Intent = Resident->Performance;
            const bool bReady = Resident->IsAtFurniture() && Speed < 9;
            bChair = bReady && Intent.bHasSeat && Intent.Posture == TEXT("seated");
            bBed = bReady && Intent.bHasBed && Intent.Posture == TEXT("reclined");
            Furniture.Mesh = Instance->GetSkelMeshComponent()->GetComponentTransform();
            bGaze = Intent.bHasLookPoint && Speed < 22;
            if (bGaze) Furniture.LookPoint = Intent.LookPoint;
            if (bChair || bBed)
            {
                Furniture.Contact = Intent;
                Furniture.Facing = FRotator(0, Resident->GetIntentYaw(), 0).Vector();
                Furniture.LadderApproach = Intent.bHasTransfer ? Intent.Transfer : Resident->GetActorLocation() -
                    FVector(0, 0, 87 + ACofateCharacter::FloorClearance);
            }
            if (Furniture.Chair < .001f && Furniture.Bed < .001f && !bChair && !bBed)
                Furniture.Facing = Resident->GetActorForwardVector();
            const FName Action(*Intent.Action);
            Furniture.Stillness = 1 - FMath::SmoothStep(4.0f, 28.0f, Speed);
            Furniture.GestureEnergy = Intent.Emotion == TEXT("开心") || Intent.Emotion == TEXT("happy") ||
                Intent.Emotion == TEXT("excited") ? .88f : .51f;
            bGesture = Action == TEXT("typing") || Action == TEXT("reading") || Action == TEXT("eating") ||
                Action == TEXT("using_phone") || Action == TEXT("drinking") || Action == TEXT("talk") ||
                Action == TEXT("listen") || Action == TEXT("tidy") || Action == TEXT("wash");
            if (bGesture || Furniture.Gesture < .01f) Furniture.Action = Action;
            if (Resident->ShouldSnapPose())
            {
                Furniture.Chair = bChair ? 1 : 0;
                Furniture.Bed = bBed ? 1 : 0;
                Furniture.Gesture = bGesture ? 1 : 0;
                Furniture.LookWeight = bGaze ? 1 : 0;
            }
        }
        if (Resident && Idle && !bInitializedPhase)
        {
            const uint32 Seed = Resident->GetAppearanceSeed();
            IdleTime = Idle->GetPlayLength() * ((Seed % 997u) / 997.0);
            Furniture.Phase = (Seed % 1021u) * .073f;
            Furniture.Temperament = (Seed % 103u) / 102.0f;
            bInitializedPhase = true;
        }
    }

    virtual void Update(float DeltaSeconds) override
    {
        if (bPaused || !Idle || !Walk || StrideSpeed < 1) return;
        Furniture.Phase = FMath::Fmod(Furniture.Phase + DeltaSeconds, 300.0f);
        Furniture.Chair = FMath::FInterpConstantTo(Furniture.Chair, bChair ? 1.0f : 0.0f, DeltaSeconds, 1.5f);
        Furniture.Bed = FMath::FInterpConstantTo(Furniture.Bed, bBed ? 1.0f : 0.0f, DeltaSeconds,
            Furniture.Contact.bHasLadder ? .35f : .87f);
        Furniture.Gesture = FMath::FInterpConstantTo(Furniture.Gesture,
            bGesture && Speed < 28 ? 1.0f : 0.0f, DeltaSeconds, 3.7f);
        Furniture.LookWeight = FMath::FInterpConstantTo(Furniture.LookWeight, bGaze ? 1.0f : 0.0f, DeltaSeconds, 2.8f);
        IdleTime = FMath::Fmod(IdleTime + DeltaSeconds, Idle->GetPlayLength());
        WalkTime = FMath::Fmod(WalkTime + DeltaSeconds * Speed / StrideSpeed, Walk->GetPlayLength());
        const float DesiredWeight = FMath::SmoothStep(5.0f, 38.0f, Speed);
        WalkWeight = FMath::FInterpConstantTo(WalkWeight, DesiredWeight, DeltaSeconds, 5.5f);
    }

    virtual bool Evaluate(FPoseContext& Output) override
    {
        if (!Idle || !Walk) return false;
        FAnimationPoseData Result(Output);
        if (WalkWeight <= UE_KINDA_SMALL_NUMBER)
        {
            Idle->GetAnimationPose(Result, FAnimExtractContext(IdleTime));
        }
        else if (WalkWeight >= 1.0f - UE_KINDA_SMALL_NUMBER)
        {
            Walk->GetAnimationPose(Result, FAnimExtractContext(WalkTime, true));
        }
        else
        {
            FPoseContext IdleContext(Output);
            FPoseContext WalkContext(Output);
            FAnimationPoseData IdlePose(IdleContext);
            FAnimationPoseData WalkPose(WalkContext);
            Idle->GetAnimationPose(IdlePose, FAnimExtractContext(IdleTime));
            Walk->GetAnimationPose(WalkPose, FAnimExtractContext(WalkTime, true));
            FAnimationRuntime::BlendTwoPosesTogether(IdlePose, WalkPose, 1.0f - WalkWeight, Result);
        }
        Furniture.Apply(Output.Pose);
        return true;
    }

private:
    const UAnimSequence* Idle;
    const UAnimSequence* Walk;
    double IdleTime = 0;
    double WalkTime = 0;
    float StrideSpeed = 0;
    float Speed = 0;
    float WalkWeight = 0;
    bool bPaused = false;
    bool bInitializedPhase = false;
    bool bChair = false;
    bool bBed = false;
    bool bGesture = false;
    bool bGaze = false;
    FCofateFurniturePose Furniture;
};

UCofateLocomotionInstance::UCofateLocomotionInstance()
{
    static ConstructorHelpers::FObjectFinderOptional<UAnimSequence> IdleAsset(
        TEXT("/Game/COFATE/Locomotion/AS_StandIdle.AS_StandIdle"));
    static ConstructorHelpers::FObjectFinderOptional<UAnimSequence> WalkAsset(
        TEXT("/Game/COFATE/Locomotion/AS_WalkForward.AS_WalkForward"));
    Idle = IdleAsset.Get();
    Walk = WalkAsset.Get();
    SetRootMotionMode(ERootMotionMode::IgnoreRootMotion);
}

bool UCofateLocomotionInstance::Supports(const USkeletalMesh& Mesh) const
{
    return Idle && Walk && Mesh.GetSkeleton() && Idle->GetSkeleton() == Mesh.GetSkeleton() &&
        Walk->GetSkeleton() == Mesh.GetSkeleton();
}

FVector UCofateLocomotionInstance::GetWalkDisplacement() const
{
    if (!Walk) return FVector::ZeroVector;
    const FVector Start = Walk->ExtractRootTrackTransform(FAnimExtractContext(0.0), nullptr).GetTranslation();
    const FVector End = Walk->ExtractRootTrackTransform(
        FAnimExtractContext(static_cast<double>(Walk->GetPlayLength())), nullptr).GetTranslation();
    return End - Start;
}

FAnimInstanceProxy* UCofateLocomotionInstance::CreateAnimInstanceProxy()
{
    return new FCofateLocomotionProxy(*this);
}

void UCofateLocomotionInstance::DestroyAnimInstanceProxy(FAnimInstanceProxy* InProxy)
{
    delete static_cast<FCofateLocomotionProxy*>(InProxy);
}
