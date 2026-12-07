#include "CofateRenderFrame.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace
{
    bool Coordinates(const TArray<TSharedPtr<FJsonValue>>& Values, bool bSeat, FVector& Out)
    {
        if (Values.Num() != (bSeat ? 3 : 2)) return false;
        double XYZ[3] = {};
        for (int32 Index = 0; Index < Values.Num(); ++Index)
        {
            if (!Values[Index] || Values[Index]->Type != EJson::Number ||
                !Values[Index]->TryGetNumber(XYZ[Index]) || !FMath::IsFinite(XYZ[Index])) return false;
        }
        Out = bSeat ? FVector(XYZ[2], XYZ[0], XYZ[1]) * 100.0
                    : FVector(XYZ[1], XYZ[0], 0.0) * 100.0;
        return true;
    }
}

bool FCofateRenderFrame::Decode(const FString& Payload, const FString& ExpectedWorld, FCofateRenderFrame& Out)
{
    TSharedPtr<FJsonObject> Json;
    if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Payload), Json) || !Json) return false;

    FCofateRenderFrame Frame;
    FString World, CoordinateSpace;
    double Version = 0;
    const TArray<TSharedPtr<FJsonValue>>* People = nullptr;
    if (!Json->TryGetNumberField(TEXT("protocol_version"), Version) || Version != 1 ||
        !Json->TryGetStringField(TEXT("coordinate_space"), CoordinateSpace) || CoordinateSpace != TEXT("cofate-metres-xz") ||
        !Json->TryGetStringField(TEXT("world_id"), World) || !World.Equals(ExpectedWorld, ESearchCase::IgnoreCase) ||
        !Json->TryGetStringField(TEXT("asset_id"), Frame.SceneAssetId) || Frame.SceneAssetId.IsEmpty() ||
        !Json->TryGetNumberField(TEXT("revision"), Frame.Revision) || Frame.Revision < 0 ||
        !Json->TryGetNumberField(TEXT("sim_time"), Frame.SimTime) || !FMath::IsFinite(Frame.SimTime) ||
        !Json->TryGetNumberField(TEXT("scale"), Frame.Rate) || !FMath::IsFinite(Frame.Rate) || Frame.Rate < 1 || Frame.Rate > 60 ||
        !Json->TryGetBoolField(TEXT("running"), Frame.bRunning) ||
        !Json->TryGetArrayField(TEXT("agents"), People)) return false;

    TSet<FString> Ids;
    for (const TSharedPtr<FJsonValue>& Item : *People)
    {
        if (!Item || Item->Type != EJson::Object) return false;
        const TSharedPtr<FJsonObject>& Actor = Item->AsObject();
        FCofateRenderResident Resident;
        double Heading = 0;
        const TArray<TSharedPtr<FJsonValue>>* Position = nullptr;
        if (!Actor || !Actor->TryGetStringField(TEXT("id"), Resident.Id) || Resident.Id.IsEmpty() || Ids.Contains(Resident.Id) ||
            !Actor->TryGetStringField(TEXT("name"), Resident.Name) ||
            !Actor->TryGetArrayField(TEXT("position"), Position) || !Coordinates(*Position, false, Resident.Ground) ||
            !Actor->TryGetNumberField(TEXT("heading"), Heading) || !FMath::IsFinite(Heading)) return false;
        Resident.Yaw = static_cast<float>(FMath::RadiansToDegrees(Heading));
        FCofatePerformance& Intent = Resident.Performance;
        Actor->TryGetStringField(TEXT("action"), Intent.Action);
        Actor->TryGetStringField(TEXT("posture"), Intent.Posture);
        Actor->TryGetStringField(TEXT("emotion"), Intent.Emotion);
        Actor->TryGetStringField(TEXT("outfit"), Intent.Outfit);
        Actor->TryGetStringField(TEXT("gaze_target"), Intent.GazeTarget);
        Actor->TryGetNumberField(TEXT("appearance"), Intent.Appearance);
        const TArray<TSharedPtr<FJsonValue>>* Seat = nullptr;
        if (Actor->TryGetArrayField(TEXT("seat"), Seat))
        {
            if (!Coordinates(*Seat, true, Intent.Seat)) return false;
            Intent.bHasSeat = true;
        }
        const TArray<TSharedPtr<FJsonValue>>* Contact = nullptr;
        if (Actor->TryGetArrayField(TEXT("bed"), Contact))
        {
            if (!Coordinates(*Contact, true, Intent.Bed)) return false;
            Intent.bHasBed = true;
        }
        if (Actor->TryGetArrayField(TEXT("ladder"), Contact))
        {
            double Radians = 0;
            if (!Intent.bHasBed || !Coordinates(*Contact, true, Intent.Ladder) ||
                !Actor->TryGetNumberField(TEXT("ladder_heading"), Radians) || !FMath::IsFinite(Radians)) return false;
            Intent.bHasLadder = true;
            Intent.LadderYaw = static_cast<float>(FMath::RadiansToDegrees(Radians));
        }
        if (Actor->TryGetArrayField(TEXT("transfer"), Contact))
        {
            if (!Coordinates(*Contact, false, Intent.Transfer)) return false;
            Intent.bHasTransfer = true;
        }
        if (Actor->TryGetArrayField(TEXT("hand_contact"), Contact))
        {
            if (!Coordinates(*Contact, true, Intent.HandContact)) return false;
            Intent.bHasHandContact = true;
        }
        Ids.Add(Resident.Id);
        Frame.Residents.Add(MoveTemp(Resident));
    }
    for (FCofateRenderResident& Resident : Frame.Residents)
    {
        const FCofateRenderResident* Partner = Frame.Residents.FindByPredicate([&Resident](const FCofateRenderResident& Other) {
            return Other.Id == Resident.Performance.GazeTarget && Other.Id != Resident.Id;
        });
        if (Partner)
        {
            Resident.Performance.bHasLookPoint = true;
            Resident.Performance.LookPoint = Partner->Performance.bHasSeat
                ? Partner->Performance.Seat + FVector(0, 0, 71)
                : Partner->Ground + FVector(0, 0, 155);
        }
    }
    Out = MoveTemp(Frame);
    return true;
}
