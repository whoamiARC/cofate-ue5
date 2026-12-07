#include "CofateCharacter.h"
#include "CofateGameMode.h"
#include "CofateLocomotionInstance.h"

#if WITH_DEV_AUTOMATION_TESTS
#include "Components/ChildActorComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "Misc/AutomationTest.h"
#include "NavigationPath.h"
#include "NavigationSystem.h"
#include "ProceduralMeshComponent.h"

namespace
{
    USkeletalMeshComponent* AnimatedBody(const ACofateCharacter& Resident)
    {
        const UChildActorComponent* Visual = Resident.FindComponentByClass<UChildActorComponent>();
        if (!Visual || !Visual->GetChildActor()) return nullptr;
        TInlineComponentArray<USkeletalMeshComponent*> Meshes(Visual->GetChildActor());
        for (USkeletalMeshComponent* Mesh : Meshes)
        {
            if (Cast<UCofateLocomotionInstance>(Mesh->GetAnimInstance())) return Mesh;
        }
        return nullptr;
    }

    // AnimInstanceProxy advances once per engine frame. Observe live frames
    // so the test uses the same animation and collision updates as gameplay.
    class FDormitoryLocomotionCheck final : public IAutomationLatentCommand
    {
    public:
        FDormitoryLocomotionCheck(FAutomationTestBase& InTest, ACofateCharacter& InResident, USkeletalMeshComponent& InBody)
            : Test(InTest), Resident(&InResident), Body(&InBody)
        {
        }

        bool Update() override
        {
            if (!Resident.IsValid() || !Body.IsValid())
            {
                Test.AddError(TEXT("The resident or its animated mesh disappeared during the test"));
                return true;
            }
            const double Now = FPlatformTime::Seconds();
            const float Delta = float(FMath::Clamp(Now - LastUpdate, 0.0, 0.05));
            LastUpdate = Now;
            Time += Delta;
            const FVector Hand = Body->GetBoneLocation(TEXT("hand_l"), EBoneSpaces::ComponentSpace);
            const FVector Ankle = Body->GetBoneLocation(TEXT("foot_l"), EBoneSpaces::ComponentSpace);

            switch (Phase)
            {
            case EPhase::WarmUp:
                if (Time < 0.12) return false;
                IdleHand = Hand;
                IdleAnkle = Ankle;
                MoveToPhase(EPhase::Idle);
                return false;
            case EPhase::Idle:
                if (Time < 0.8) return false;
                Test.TestFalse(TEXT("The idle clip changes a live skeletal pose"), Hand.Equals(IdleHand, 0.3));
                BeginWalk(FVector(158, 0, 0), 180);
                MoveToPhase(EPhase::Walk);
                return false;
            case EPhase::Walk:
                Resident->AdvancePose(Delta, true);
                AnkleMotion = FMath::Max(AnkleMotion, FVector::Dist(IdleAnkle, Ankle));
                if (Resident->GetPresentationSpeed() > 45)
                {
                    ContactHeight = FMath::Min(ContactHeight, FMath::Min(
                        Body->GetBoneLocation(TEXT("ball_l"), EBoneSpaces::WorldSpace).Z,
                        Body->GetBoneLocation(TEXT("ball_r"), EBoneSpaces::WorldSpace).Z));
                }
                if (Time < 0.52) return false;
                Test.TestTrue(TEXT("A running resident moves along the aisle"), Resident->GetActorLocation().X < 205);
                Test.TestTrue(FString::Printf(TEXT("Walking moves the ankle relative to the capsule (%.1f cm)"), AnkleMotion),
                    AnkleMotion > 12);
                Test.TestTrue(TEXT("The resident reaches a measurable walking pace"), ContactHeight < 1000);
                Test.TestTrue(FString::Printf(TEXT("At least one foot reaches floor height during the stride (%.1f cm)"),
                    FMath::Min(ContactHeight, 1000.0)),
                    ContactHeight >= -4 && ContactHeight <= 12);
                Test.AddInfo(FString::Printf(TEXT("Measured ankle excursion: %.1f cm; lowest ball joint height: %.1f cm"),
                    AnkleMotion, FMath::Min(ContactHeight, 1000.0)));
                Resident->AdvancePose(Delta, false);
                PausedLocation = Resident->GetActorLocation();
                MoveToPhase(EPhase::SettlePause);
                return false;
            case EPhase::SettlePause:
                // Allow an already queued animation evaluation to finish.
                if (Time < 0.1) return false;
                PausedAnkle = Ankle;
                MoveToPhase(EPhase::Paused);
                return false;
            case EPhase::Paused:
                if (Time < 0.25) return false;
                Test.TestEqual(TEXT("A paused resident stays put"), Resident->GetActorLocation(), PausedLocation);
                Test.TestTrue(TEXT("Pause freezes the evaluated pose"), Ankle.Equals(PausedAnkle, 0.1));
                BeginWalk(FVector(323, 0, 0), 0);
                MoveToPhase(EPhase::Wall);
                return false;
            case EPhase::Wall:
                Resident->AdvancePose(Delta, true);
                if (Time < 1.7) return false;
                Test.TestTrue(TEXT("A blocked resident reaches the wall and stops walking"),
                    Resident->GetActorLocation().X > 220 && Resident->GetActorLocation().X < 253 &&
                    Resident->GetPresentationSpeed() < 0.5);
                Resident->ApplyIntent(FVector(-97, -39, 0), -90, FCofatePerformance{}, true);
                Contact.Action = TEXT("typing");
                Contact.Posture = TEXT("seated");
                Contact.bHasSeat = true;
                Contact.Seat = FVector(-97, -86, 50.5);
                Contact.bHasHandContact = true;
                Contact.HandContact = FVector(-97, -140.5, 81.5);
                Contact.Outfit = TEXT("hoodie");
                Resident->ApplyIntent(FVector(-97, -39, 0), -90, Contact, false);
                MoveToPhase(EPhase::Chair);
                return false;
            case EPhase::Chair:
            {
                Resident->AdvancePose(Delta, true);
                if (Time < 1.1) return false;
                const FVector Hip = Body->GetBoneLocation(TEXT("pelvis"));
                Test.TestTrue(FString::Printf(TEXT("Hips align with the chair rather than the aisle (%.1f, %.1f, %.1f)"),
                    Hip.X, Hip.Y, Hip.Z), FVector::Dist(Hip, Contact.Seat + FVector(0, 0, 12)) < 5);
                const FVector Foot = Body->GetBoneLocation(TEXT("foot_l"));
                Test.TestTrue(TEXT("The seated foot reaches the floor"), Foot.Z > 2 && Foot.Z < 16);
                const FVector Knuckle = Body->GetBoneLocation(TEXT("middle_01_r"));
                Test.TestTrue(FString::Printf(TEXT("The hand is over the laptop's keyboard (%.1f cm)"),
                    FVector::Dist(Knuckle, Contact.HandContact)),
                    FVector::Dist(Knuckle, Contact.HandContact) < 18 && Knuckle.Z > Contact.HandContact.Z - 4);
                UProceduralMeshComponent* Clothes = Resident->FindComponentByClass<UProceduralMeshComponent>();
                auto* Section = Clothes ? Clothes->GetProcMeshSection(0) : nullptr;
                Test.TestTrue(TEXT("The rendered hoodie and trousers have garment geometry"),
                    Section && Section->ProcVertexBuffer.Num() > 400 && Clothes->GetMaterial(0) != nullptr);
                TInlineComponentArray<USkeletalMeshComponent*> BodyParts(Body->GetOwner());
                const bool bOnlyOneClothingSurface = !BodyParts.ContainsByPredicate([](const USkeletalMeshComponent* Part)
                {
                    const USkeletalMesh* Mesh = Part->GetSkeletalMeshAsset();
                    return Mesh && Mesh->GetName().EndsWith(TEXT("_Outfits")) && Part->IsVisible();
                });
                Test.TestTrue(TEXT("The old outfit is hidden while the new garment is worn"), bOnlyOneClothingSurface);
                HoodieVertices = Section ? Section->ProcVertexBuffer.Num() : 0;
                Contact.Outfit = TEXT("blazer");
                Resident->ApplyIntent(FVector(-97, -39, 0), -90, Contact, false);
                MoveToPhase(EPhase::Jacket);
                return false;
            }
            case EPhase::Jacket:
            {
                Resident->AdvancePose(Delta, true);
                if (Time < .2) return false;
                UProceduralMeshComponent* Clothes = Resident->FindComponentByClass<UProceduralMeshComponent>();
                auto* Section = Clothes ? Clothes->GetProcMeshSection(0) : nullptr;
                Test.TestTrue(TEXT("Changing clothes changes geometry, not only the dye"),
                    Section && Section->ProcVertexBuffer.Num() != HoodieVertices);
                Resident->ApplyIntent(FVector(-97, -39, 0), -90, FCofatePerformance{}, false);
                MoveToPhase(EPhase::Rise);
                return false;
            }
            case EPhase::Rise:
                Resident->AdvancePose(Delta, true);
                if (Time < 1.0) return false;
                Test.TestTrue(TEXT("Standing returns the hips above normal chair height"),
                    Body->GetBoneLocation(TEXT("pelvis")).Z > 81);
                Resident->ApplyIntent(FVector(-201.5, -39, 0), 180, FCofatePerformance{}, true);
                Contact = {};
                Contact.bHasBed = true;
                Contact.bHasLadder = true;
                Contact.bHasTransfer = true;
                Contact.Bed = FVector(-127, -139, 189.2);
                Contact.Transfer = FVector(-201.5, -39, 0);
                Contact.Ladder = FVector(-201.5, -92, 1);
                Contact.LadderYaw = -90;
                Contact.Action = TEXT("sleeping");
                Contact.Posture = TEXT("reclined");
                Resident->ApplyIntent(Contact.Transfer, 180, Contact, false);
                MoveToPhase(EPhase::Climb);
                return false;
            case EPhase::Climb:
                Resident->AdvancePose(Delta, true);
                if (Time < 1.15) return false;
                Test.TestTrue(TEXT("The resident rises alongside the ladder before reclining"),
                    Body->GetBoneLocation(TEXT("pelvis")).Z > 125);
                MoveToPhase(EPhase::Bed);
                return false;
            case EPhase::Bed:
            {
                Resident->AdvancePose(Delta, true);
                if (Time < 2.35) return false;
                const FVector Hip = Body->GetBoneLocation(TEXT("pelvis"));
                const FVector Head = Body->GetBoneLocation(TEXT("head"));
                Test.TestTrue(FString::Printf(TEXT("The hips land on the upper mattress (%.1f cm)"), Hip.Z), Hip.Z > 196 && Hip.Z < 210);
                Test.TestTrue(TEXT("The torso is horizontal on the mattress"),
                    FVector::Dist2D(Head, Hip) > 43 && FMath::Abs(Head.Z - Hip.Z) < 21);
                Resident->Destroy();
                return true;
            }
            }
            return true;
        }

    private:
        enum class EPhase { WarmUp, Idle, Walk, SettlePause, Paused, Wall, Chair, Jacket, Rise, Climb, Bed };

        void MoveToPhase(EPhase Next)
        {
            Phase = Next;
            Time = 0;
        }

        void BeginWalk(const FVector& Destination, float Yaw)
        {
            FCofatePerformance Walk;
            Walk.Action = TEXT("walk_to");
            Resident->ApplyIntent(Destination, Yaw, Walk, false);
        }

        FAutomationTestBase& Test;
        TWeakObjectPtr<ACofateCharacter> Resident;
        TWeakObjectPtr<USkeletalMeshComponent> Body;
        EPhase Phase = EPhase::WarmUp;
        double LastUpdate = FPlatformTime::Seconds();
        double Time = 0;
        double ContactHeight = TNumericLimits<double>::Max();
        double AnkleMotion = 0;
        FVector IdleHand = FVector::ZeroVector;
        FVector IdleAnkle = FVector::ZeroVector;
        FVector PausedLocation = FVector::ZeroVector;
        FVector PausedAnkle = FVector::ZeroVector;
        FCofatePerformance Contact;
        int32 HoodieVertices = 0;
    };
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FCofateDormitoryTest, "COFATE.World.Dormitory",
    EAutomationTestFlags::ClientContext | EAutomationTestFlags::EngineFilter)

bool FCofateDormitoryTest::RunTest(const FString&)
{
    UWorld* World = nullptr;
    for (const FWorldContext& Context : GEngine->GetWorldContexts())
    {
        if (Context.WorldType == EWorldType::Game) World = Context.World();
    }
    if (!TestNotNull(TEXT("Launch the test in the standalone dormitory game"), World)) return false;

    TActorIterator<ACofateEnvironment> Environment(World);
    if (!TestTrue(TEXT("The saved level contains a native COFATE environment"), bool(Environment))) return false;
    TestEqual(TEXT("The level matches the backend asset"), Environment->SceneAssetId, FString(TEXT("compact-loft-dorm")));
    TestFalse(TEXT("The diagnostic floor is disabled"), Environment->bShowDiagnosticFloor);

    FHitResult Hit;
    TestTrue(TEXT("The center aisle has a physical floor"),
        World->LineTraceSingleByChannel(Hit, FVector(72, 0, 35), FVector(72, 0, -45), ECC_Visibility));
    TestTrue(TEXT("The floor top aligns with the authoritative ground plane"),
        Hit.bBlockingHit && FMath::IsNearlyZero(Hit.ImpactPoint.Z, 1.0));
    TestTrue(TEXT("A resident capsule is blocked by a loft furniture hull"),
        World->SweepSingleByChannel(Hit, FVector(95, 8, 90), FVector(95, 125, 90),
            FQuat::Identity, ECC_WorldDynamic, FCollisionShape::MakeCapsule(23, 87)));
    TestTrue(TEXT("The window wall blocks passage"),
        World->LineTraceSingleByChannel(Hit, FVector(-250, 0, 120), FVector(-310, 0, 120), ECC_Visibility));
    TestFalse(TEXT("The entry door opening stays clear"),
        World->LineTraceSingleByChannel(Hit, FVector(248, 91, 130), FVector(300, 91, 130), ECC_Visibility));

    UNavigationPath* Route = UNavigationSystemV1::FindPathToLocationSynchronously(
        World, FVector(-207, 0, 12), FVector(210, 0, 12));
    TestTrue(TEXT("Recast finds a complete route through the aisle"),
        Route && Route->IsValid() && !Route->IsPartial());

    TestEqual(TEXT("Eight runtime MetaHumans are bound to the level"), Environment->ResidentVisuals.Num(), 8);
    for (int32 Appearance = 0; Appearance < 8; ++Appearance)
    {
        TestTrue(FString::Printf(TEXT("The default dorm appearance %d is bound"), Appearance),
            Environment->ResidentVisuals.Contains(Appearance));
    }
    TSet<UClass*> DistinctVisuals;
    for (const TPair<int32, TSubclassOf<AActor>>& Entry : Environment->ResidentVisuals)
    {
        DistinctVisuals.Add(Entry.Value.Get());
    }
    TestEqual(TEXT("Each bound appearance has its own class"), DistinctVisuals.Num(), Environment->ResidentVisuals.Num());

    int32 RenderableResidents = 0;
    int32 AnimatedResidents = 0;
    for (TActorIterator<ACofateCharacter> It(World); It; ++It)
    {
        UChildActorComponent* Visual = It->FindComponentByClass<UChildActorComponent>();
        if (!Visual || !Visual->GetChildActor()) continue;
        TArray<USkeletalMeshComponent*> Meshes;
        Visual->GetChildActor()->GetComponents(Meshes);
        const int32 MeshCount = Meshes.FilterByPredicate([](const USkeletalMeshComponent* Mesh)
        {
            return Mesh->GetSkeletalMeshAsset() != nullptr;
        }).Num();
        if (MeshCount >= 2) ++RenderableResidents;
        if (AnimatedBody(**It)) ++AnimatedResidents;
        TestTrue(TEXT("Each preview resident has scalp hair"), It->HasScalpHair());
    }
    TestEqual(TEXT("Local preview spawns each mapped resident with skeletal meshes"),
        RenderableResidents, 4);
    TestEqual(TEXT("Every preview resident uses the locomotion controller"),
        AnimatedResidents, RenderableResidents);

    ACofateCharacter* TestResident = World->SpawnActor<ACofateCharacter>(FVector(230, 0, 89), FRotator(0, 180, 0));
    if (!TestNotNull(TEXT("Spawn the movement test resident"), TestResident)) return false;
    for (const auto& Entry : Environment->ResidentVisuals)
    {
        TestResident->SetNativeVisual(Entry.Value);
        TestTrue(FString::Printf(TEXT("Appearance %d has scalp hair and a compatible body rig"), Entry.Key),
            TestResident->HasScalpHair() && AnimatedBody(*TestResident) != nullptr);
    }
    TestResident->SetNativeVisual(Environment->ResidentVisuals.FindRef(0));
    USkeletalMeshComponent* TestBody = AnimatedBody(*TestResident);
    if (!TestNotNull(TEXT("The test resident uses the runtime animation instance"), TestBody))
    {
        TestResident->Destroy();
        return false;
    }
    ADD_LATENT_AUTOMATION_COMMAND(FDormitoryLocomotionCheck(*this, *TestResident, *TestBody));
    return !HasAnyErrors();
}
#endif
