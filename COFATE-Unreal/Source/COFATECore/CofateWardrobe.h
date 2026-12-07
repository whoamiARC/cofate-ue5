#pragma once

#include "CoreMinimal.h"

class UProceduralMeshComponent;
class USkeletalMeshComponent;

// Garments share the resident's body pose but have their own visible cuts and fabric.
void UpdateCofateWardrobe(UProceduralMeshComponent& Garment, const USkeletalMeshComponent& Body,
    const FString& Outfit, int32 Appearance, uint32 Variation);
