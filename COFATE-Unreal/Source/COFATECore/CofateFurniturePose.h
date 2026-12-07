#pragma once

#include "BonePose.h"
#include "CofateCharacter.h"

// Presentation data copied on the game thread before animation evaluation.
struct FCofateFurniturePose
{
    FCofatePerformance Contact;
    FTransform Mesh;
    FVector Facing = FVector::ForwardVector;
    FVector LadderApproach = FVector::ZeroVector;
    FVector LookPoint = FVector::ZeroVector;
    float LookWeight = 0;
    float Chair = 0;
    float Bed = 0;
    float Gesture = 0;
    float Phase = 0;
    float Stillness = 1;
    float Temperament = .5f;
    float GestureEnergy = .6f;
    FName Action;

    void Apply(FCompactPose& Pose) const;
};
