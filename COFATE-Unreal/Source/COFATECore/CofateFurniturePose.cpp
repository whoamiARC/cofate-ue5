#include "CofateFurniturePose.h"

namespace
{
struct FRig
{
    FCompactPose& Local;

    FCompactPoseBoneIndex Bone(FName Name) const
    {
        const FBoneContainer& Bones = Local.GetBoneContainer();
        return Bones.MakeCompactPoseIndex(FMeshPoseBoneIndex(Bones.GetPoseBoneIndexForBoneName(Name)));
    }

    FTransform Global(FCompactPoseBoneIndex Index) const
    {
        FTransform Result = Local[Index];
        for (Index = Local.GetParentBoneIndex(Index); Index.IsValid(); Index = Local.GetParentBoneIndex(Index))
            Result *= Local[Index];
        return Result;
    }

    void Set(FCompactPoseBoneIndex Index, const FTransform& Transform)
    {
        const FCompactPoseBoneIndex Parent = Local.GetParentBoneIndex(Index);
        Local[Index] = Parent.IsValid() ? Transform.GetRelativeTransform(Global(Parent)) : Transform;
    }

    void Aim(FCompactPoseBoneIndex Index, FCompactPoseBoneIndex Child, const FVector& Point, float Weight)
    {
        FTransform Joint = Global(Index);
        const FVector From = Global(Child).GetLocation() - Joint.GetLocation();
        const FVector To = Point - Joint.GetLocation();
        if (From.IsNearlyZero() || To.IsNearlyZero()) return;
        const FQuat Turn = FQuat::FindBetweenVectors(From, To);
        Joint.SetRotation(FQuat::Slerp(FQuat::Identity, Turn, Weight) * Joint.GetRotation());
        Set(Index, Joint);
    }

    void Reach(const FName* Names, const FVector& Point, const FVector& Bend, float Weight, bool bLevelFoot)
    {
        const FCompactPoseBoneIndex Top = Bone(Names[0]), Mid = Bone(Names[1]), End = Bone(Names[2]);
        if (!Top.IsValid() || !Mid.IsValid() || !End.IsValid() || Weight < UE_KINDA_SMALL_NUMBER) return;
        const FVector Base = Global(Top).GetLocation();
        const FVector Joint = Global(Mid).GetLocation();
        const FTransform EndPose = Global(End);
        const double Upper = FVector::Distance(Base, Joint);
        const double Lower = FVector::Distance(Joint, EndPose.GetLocation());
        const FVector Axis = (Point - Base).GetSafeNormal();
        const FVector Pole = FVector::VectorPlaneProject(Bend, Axis).GetSafeNormal();
        if (Upper < 1 || Lower < 1 || Axis.IsNearlyZero() || Pole.IsNearlyZero()) return;
        const double Distance = FMath::Clamp(FVector::Distance(Point, Base), FMath::Abs(Upper - Lower) + .1, Upper + Lower - .1);
        const double Along = (FMath::Square(Upper) - FMath::Square(Lower) + FMath::Square(Distance)) / (2 * Distance);
        const double Out = FMath::Sqrt(FMath::Max(0.0, FMath::Square(Upper) - FMath::Square(Along)));
        Aim(Top, Mid, Base + Axis * Along + Pole * Out, Weight);
        Aim(Mid, End, Base + Axis * Distance, Weight);
        if (bLevelFoot)
        {
            FTransform Adjusted = Global(End);
            Adjusted.SetRotation(FQuat::Slerp(Adjusted.GetRotation(), EndPose.GetRotation(), Weight));
            Set(End, Adjusted);
        }
    }
};

const FName Legs[][3] = {{TEXT("thigh_l"), TEXT("calf_l"), TEXT("foot_l")},
                         {TEXT("thigh_r"), TEXT("calf_r"), TEXT("foot_r")}};
const FName Arms[][3] = {{TEXT("upperarm_l"), TEXT("lowerarm_l"), TEXT("hand_l")},
                         {TEXT("upperarm_r"), TEXT("lowerarm_r"), TEXT("hand_r")}};
}

void FCofateFurniturePose::Apply(FCompactPose& Pose) const
{
    const float Weight = FMath::Max(Chair, Bed);
    if (Weight < .001f && Gesture < .001f && LookWeight < .001f && Stillness < .001f) return;
    FRig Rig{Pose};
    const FCompactPoseBoneIndex Pelvis = Rig.Bone(TEXT("pelvis"));
    const FCompactPoseBoneIndex UpperSpine = Rig.Bone(TEXT("spine_04"));
    if (!Pelvis.IsValid() || !UpperSpine.IsValid()) return;

    const FVector Up = Mesh.InverseTransformVectorNoScale(FVector::UpVector);
    const FVector Forward = Mesh.InverseTransformVectorNoScale(Facing);
    const FVector Right = FVector::CrossProduct(Up, Forward).GetSafeNormal();
    const auto At = [this](const FVector& Point) { return Mesh.InverseTransformPosition(Point); };
    const FTransform Original = Rig.Global(Pelvis);
    const FVector OriginalHip = Original.GetLocation();
    const double Breath = .43 * FMath::Sin(Phase * (1.42 + Temperament * .38));
    const bool bLoft = Bed > 0 && Contact.bHasLadder;
    const float Rise = bLoft ? FMath::SmoothStep(0.02f, .71f, Bed) : 0;
    const float Recline = bLoft ? FMath::SmoothStep(.68f, 1.0f, Bed) : FMath::SmoothStep(0.0f, 1.0f, Bed);
    const float Climb = bLoft ? FMath::SmoothStep(0.0f, .12f, Bed) * (1 - Recline) : 0;
    const FVector RailForward = Mesh.InverseTransformVectorNoScale(
        FRotator(0, Contact.LadderYaw, 0).Vector());
    const FVector RailRight = FVector::CrossProduct(Up, RailForward).GetSafeNormal();

    if (Weight >= .001f)
    {
        FTransform Hips = Original;
        if (Bed >= Chair)
        {
            FVector Hip = At(Contact.Bed) + Up * (12 + Breath);
            if (bLoft)
            {
                const FVector Base = At(LadderApproach);
                const FVector Rail = At(Contact.Ladder) - RailForward * 26;
                const FVector LadderHip = FMath::Lerp(Base, Rail, FMath::SmoothStep(0.0f, .2f, Bed)) +
                    Up * FMath::Lerp(86.0f, Contact.Bed.Z - LadderApproach.Z + 18.0, Rise);
                Hip = FMath::Lerp(LadderHip, Hip, Recline);
            }
            else
            {
                Hip = FMath::Lerp(OriginalHip, Hip, Recline);
            }
            const FQuat Lie(Right, -HALF_PI * Recline);
            const FQuat Align = FQuat::FindBetweenNormals(Forward, RailForward);
            Hips.SetRotation(FQuat::Slerp(FQuat::Identity, Align, Climb) * Lie * Hips.GetRotation());
            Hips.SetLocation(Hip);
        }
        else
        {
            const float Ease = FMath::SmoothStep(0.0f, 1.0f, Chair);
            const FVector SeatHip = At(Contact.Seat) + Up * (12 + Breath);
            Hips.SetLocation(FMath::Lerp(OriginalHip, SeatHip, Ease) +
                Forward * (9 * FMath::Sin(PI * Ease)));
            const double Lean = FMath::Sin(PI * Ease) * .34 + .07 * Ease;
            Hips.SetRotation(FQuat(Right, Lean) * Hips.GetRotation());
        }
        Rig.Set(Pelvis, Hips);
    }

    if (Climb < .03f && Recline < .25f && Stillness > .001f)
    {
        FTransform Ribcage = Rig.Global(UpperSpine);
        const double Sway = FMath::Sin(Phase * (.50 + .13 * Temperament));
        const double Speaking = Action == TEXT("talk") ? Gesture * GestureEnergy : 0;
        const double Lean = (.015 * Sway + .027 * Speaking) * Stillness * (1 - Chair * .6);
        Ribcage.AddToTranslation(Up * Breath * Stillness * .27);
        Ribcage.SetRotation(FQuat(Forward, Lean) * FQuat(Right, Breath * .018 * Stillness) * Ribcage.GetRotation());
        Rig.Set(UpperSpine, Ribcage);
    }

    const FVector Hips = Rig.Global(Pelvis).GetLocation();
    const FVector Chest = Rig.Global(UpperSpine).GetLocation();
    const float Seated = FMath::SmoothStep(.04f, 1.0f, Chair) * (1 - Recline);
    for (int32 Side = 0; Side < 2; ++Side)
    {
        const double Sign = Side == 0 ? -1 : 1;
        if (Seated > .001f)
        {
            const FVector Foot = At(Contact.Seat) + Forward * (38 + Side * 3) +
                Right * Sign * 12 + Up * (7 - Contact.Seat.Z);
            Rig.Reach(Legs[Side], Foot, Forward, Seated, true);
        }
        if (Climb > .001f)
        {
            const double Cycle = Rise * 6 + Side * .5;
            const double Rung = FMath::Clamp((FMath::FloorToDouble(Cycle) + FMath::SmoothStep(
                .12, .92, FMath::Frac(Cycle))) * 25.0, 0.0, 150.0);
            const FVector Rail = At(Contact.Ladder) + RailRight * Sign * 13;
            Rig.Reach(Legs[Side], Rail - RailForward * 7 + Up * (Rung + 7), RailForward, Climb, true);
            Rig.Reach(Arms[Side], Rail + Up * FMath::Min(179.0, Rung + 113), -RailForward, Climb, false);
        }
        if (Recline > .001f)
        {
            Rig.Reach(Arms[Side], Hips + Right * Sign * 23 + Up * 12 + Forward * 9, Up, Recline * .9f, false);
        }
        if (Climb > .03f || Recline > .25f) continue;

        FVector Hand = Hips + Forward * 25 + Right * Sign * 13 - Up * 1;
        float ArmWeight = Seated * .84f;
        const double Shift = FMath::Sin(Phase * (Side ? 5.1 : 6.0));
        if (Action == TEXT("typing") || Action == TEXT("reading"))
        {
            Hand = Seated > .4f
                ? At(Contact.Seat) + Forward * (48 + Shift * 2) + Right * Sign * 13 +
                    Up * (79 - Contact.Seat.Z + FMath::Abs(Shift) * 1.4)
                : Chest + Forward * 28 + Right * Sign * 10 - Up * 26;
            if (Seated > .4f && Contact.bHasHandContact)
                Hand = At(Contact.HandContact) - Forward * 8 + Right * Sign * 9 +
                    Up * (3.5 + FMath::Abs(Shift) * 1.4);
            ArmWeight = FMath::Max(ArmWeight, Gesture * .94f);
        }
        else if (Action == TEXT("drinking") || Action == TEXT("eating"))
        {
            const bool bDrink = Action == TEXT("drinking");
            const double Pace = bDrink ? 1.4 : .86;
            const double Sip = FMath::SmoothStep(.0, .92, FMath::Sin(Phase * Pace));
            if (Side == 1)
            {
                const auto Head = Rig.Bone(TEXT("head"));
                if (Head.IsValid())
                    Hand = FMath::Lerp(Chest + Forward * 24 + Right * 13 - Up * 26,
                        Rig.Global(Head).GetLocation() + Forward * 19 + Right * 4 - Up * (bDrink ? 8 : 4), Sip);
                ArmWeight = FMath::Max(ArmWeight, Gesture * .95f);
            }
        }
        else if (Action == TEXT("using_phone"))
        {
            Hand = Chest + Forward * 29 + Right * Sign * 8 + Up * (-17 + Shift * 2);
            ArmWeight = FMath::Max(ArmWeight, Gesture * .92f);
        }
        else if (Action == TEXT("talk") || Action == TEXT("listen"))
        {
            const bool bPreferredHand = (Temperament >= .29f) == (Side == 1);
            const double Cycle = FMath::Sin(Phase * (2.35 + Temperament) + Side * 2.2);
            const double Phrase = FMath::SmoothStep(-.25, .89, Cycle) *
                FMath::SmoothStep(-.28, .82, FMath::Sin(Phase * 1.11));
            const double Emphasis = Action == TEXT("talk") ? Phrase * (bPreferredHand ? 1.0 : .34) * GestureEnergy : 0;
            Hand = FMath::Lerp(Hand, Chest + Forward * (24 + Emphasis * 13) +
                Right * Sign * (15 + Emphasis * 8) - Up * (25 - Emphasis * 15), Emphasis);
            ArmWeight = FMath::Max(ArmWeight, Gesture * Emphasis);
        }
        else if (Action == TEXT("tidy") || Action == TEXT("wash"))
        {
            const bool bWashing = Action == TEXT("wash");
            Hand = Hips + Forward * (bWashing ? 21 : 28 + Shift * 9) +
                Right * (bWashing ? Sign * 5 + Shift * 3 : Sign * (13 + Shift * 5)) +
                Up * (bWashing ? 4 + Shift * 2 : 15 + Shift * 10);
            ArmWeight = FMath::Max(ArmWeight, Gesture * .82f);
        }
        Rig.Reach(Arms[Side], Hand, Right * Sign - Up, ArmWeight, false);
        if (Seated > .7f && Contact.bHasHandContact && Gesture > .5f &&
            (Action == TEXT("typing") || Action == TEXT("reading")))
        {
            const auto Wrist = Rig.Bone(Arms[Side][2]);
            const auto Fingers = Rig.Bone(Side == 0 ? TEXT("middle_01_l") : TEXT("middle_01_r"));
            if (Wrist.IsValid() && Fingers.IsValid())
                Rig.Aim(Wrist, Fingers, At(Contact.HandContact) + Right * Sign * 9, Gesture * .78f);
        }
    }

    // Looking and speaking use small head movements independent of the walking cycle.
    const FCompactPoseBoneIndex Head = Rig.Bone(TEXT("head"));
    if (Head.IsValid() && Recline < .2f && Climb < .1f)
    {
        const bool bFocus = Action == TEXT("typing") || Action == TEXT("reading") || Action == TEXT("using_phone");
        FTransform HeadTransform = Rig.Global(Head);
        const double Ack = Action == TEXT("listen") ? Gesture * .10 *
            FMath::SmoothStep(.56, 1.0, FMath::Sin(Phase * 1.54)) : 0;
        const double Nod = (bFocus ? .16 * Gesture : 0) + Ack + .016 * FMath::Sin(Phase * 1.3);
        const FVector Look = (At(LookPoint) - HeadTransform.GetLocation()).GetSafeNormal();
        const double Turn = FMath::Clamp(FMath::Atan2(FVector::DotProduct(Look, Right),
            FVector::DotProduct(Look, Forward)), -.76, .76);
        const double Scan = .081 * FMath::Sin(Phase * .57 + Temperament) * Stillness * (1 - Gesture);
        HeadTransform.SetRotation(FQuat(Up, Turn * LookWeight + Scan * (1 - LookWeight)) *
            FQuat(Right, Nod * Stillness) * HeadTransform.GetRotation());
        Rig.Set(Head, HeadTransform);
    }
}
