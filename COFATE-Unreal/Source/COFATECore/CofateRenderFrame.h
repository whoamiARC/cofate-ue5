#pragma once

#include "CoreMinimal.h"
#include "CofateCharacter.h"

struct FCofateRenderResident
{
    FString Id;
    FString Name;
    FVector Ground = FVector::ZeroVector;
    float Yaw = 0;
    FCofatePerformance Performance;
};

struct FCofateRenderFrame
{
    FString SceneAssetId;
    int64 Revision = -1;
    double SimTime = 0;
    double Rate = 1;
    bool bRunning = false;
    TArray<FCofateRenderResident> Residents;

    static bool Decode(const FString& Payload, const FString& ExpectedWorld, FCofateRenderFrame& Out);
};
