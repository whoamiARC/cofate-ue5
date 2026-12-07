#include "CofateWardrobe.h"
#include "Components/SkeletalMeshComponent.h"
#include "ProceduralMeshComponent.h"

namespace
{
enum class ECut { Blazer, Hoodie, Field, Cardigan, Apron, Scholar, Rider };
struct FPattern
{
    const TCHAR* Name;
    ECut Cut;
    FColor Fabric;
    FColor Trousers;
    FColor Trim;
    float Ease;
    float Sleeve;
    float Hem;
};
const FPattern Patterns[] = {
    {TEXT("blazer"), ECut::Blazer, {37, 57, 86}, {39, 45, 60}, {75, 98, 125}, 1.11f, .93f, 11},
    {TEXT("hoodie"), ECut::Hoodie, {141, 70, 50}, {69, 83, 99}, {192, 158, 128}, 1.15f, .99f, 12},
    {TEXT("field"), ECut::Field, {86, 102, 75}, {71, 72, 64}, {139, 133, 99}, 1.13f, .31f, 10},
    {TEXT("cardigan"), ECut::Cardigan, {132, 83, 99}, {73, 67, 77}, {170, 132, 138}, 1.10f, .94f, 16},
    {TEXT("apron"), ECut::Apron, {41, 96, 108}, {54, 62, 68}, {184, 126, 63}, 1.04f, .35f, 10},
    {TEXT("scholar"), ECut::Scholar, {35, 115, 117}, {30, 59, 78}, {222, 192, 124}, 1.18f, .96f, 39},
    {TEXT("rider"), ECut::Rider, {82, 55, 106}, {41, 44, 66}, {202, 145, 82}, 1.10f, .84f, 25},
};

struct FRing
{
    FVector Center;
    double Width;
    double Depth;
};

struct FClothMesh
{
    TArray<FVector> Vertices, Normals;
    TArray<FVector2D> UV;
    TArray<int32> Indices;
    TArray<FLinearColor> Colors;
    TArray<FProcMeshTangent> Tangents;

    void Vertex(const FVector& Position, const FVector& Normal, const FVector2D& Texcoord,
        const FLinearColor& Color)
    {
        Vertices.Add(Position);
        Normals.Add(Normal.GetSafeNormal());
        UV.Add(Texcoord);
        Colors.Add(Color);
    }

    void Triangle(int32 A, int32 B, int32 C)
    {
        const FVector ToB = Vertices[B] - Vertices[A], ToC = Vertices[C] - Vertices[A];
        const FVector Normal = Normals[A] + Normals[B] + Normals[C];
        // The mesh proxy uses clockwise front faces.
        if (FVector::DotProduct(FVector::CrossProduct(ToC, ToB), Normal) < 0) Swap(B, C);
        Indices.Append({A, B, C});
    }

    void Tube(TConstArrayView<FRing> Rings, const FVector& Reference, const FLinearColor& Dye,
        bool bClosed = false, const FVector& FixedAxis = FVector::ZeroVector)
    {
        constexpr int32 Sides = 24;
        const int32 Base = Vertices.Num();
        for (int32 Row = 0; Row < Rings.Num(); ++Row)
        {
            const FRing& Ring = Rings[Row];
            const FVector Axis = FixedAxis.IsZero() ? (Rings[FMath::Min(Row + 1, Rings.Num() - 1)].Center -
                Rings[FMath::Max(Row - 1, 0)].Center).GetSafeNormal() : FixedAxis;
            const FVector Side = FVector::VectorPlaneProject(Reference, Axis).GetSafeNormal();
            const FVector Front = FVector::CrossProduct(Side, Axis).GetSafeNormal();
            for (int32 Col = 0; Col <= Sides; ++Col)
            {
                const double Angle = 2 * PI * Col / Sides;
                const FVector Bow = Front * FMath::Cos(Angle);
                const FVector Flank = Side * FMath::Sin(Angle);
                const double Fold = .25 * FMath::Sin(Angle * 5 + Row * .55);
                const FVector Point = Ring.Center + Bow * (Ring.Depth + Fold) + Flank * (Ring.Width + Fold);
                Vertex(Point, Bow / Ring.Depth + Flank / Ring.Width, FVector2D(double(Col) / Sides, Row * .15),
                    Dye * (1 + Fold * .14));
                if (Row == 0 || Col == 0) continue;
                const int32 A = Base + (Row - 1) * (Sides + 1) + Col;
                const int32 B = A + Sides + 1;
                Triangle(A - 1, A, B - 1);
                Triangle(A, B, B - 1);
            }
        }
        if (bClosed)
        {
            const FVector Along = (Rings.Last().Center - Rings[0].Center).GetSafeNormal();
            const int32 Back = Vertices.Num();
            Vertex(Rings[0].Center, -Along, FVector2D(.5, .5), Dye);
            const int32 Toe = Vertices.Num();
            Vertex(Rings.Last().Center, Along, FVector2D(.5, .5), Dye);
            const int32 Last = Base + (Rings.Num() - 1) * (Sides + 1);
            for (int32 Index = 0; Index < Sides; ++Index)
            {
                Triangle(Back, Base + Index + 1, Base + Index);
                Triangle(Toe, Last + Index, Last + Index + 1);
            }
        }
    }

    void Panel(const FVector& A, const FVector& B, const FVector& C, const FVector& D,
        const FVector& Outward, const FLinearColor& Color)
    {
        const int32 Start = Vertices.Num();
        Vertex(A, Outward, FVector2D(0, 0), Color);
        Vertex(B, Outward, FVector2D(1, 0), Color);
        Vertex(C, Outward, FVector2D(1, 1), Color * .91f);
        Vertex(D, Outward, FVector2D(0, 1), Color * .91f);
        Triangle(Start, Start + 1, Start + 2);
        Triangle(Start, Start + 2, Start + 3);
    }
};
}

void UpdateCofateWardrobe(UProceduralMeshComponent& Garment, const USkeletalMeshComponent& Body,
    const FString& Outfit, int32 Appearance, uint32 Variation)
{
    static constexpr int32 Defaults[] = {1, 4, 2, 0, 3, 0, 5, 6};
    const FPattern* Pattern = &Patterns[Defaults[FMath::Clamp(Appearance, 0, UE_ARRAY_COUNT(Defaults) - 1)]];
    for (const FPattern& Candidate : Patterns)
    {
        if (Outfit == Candidate.Name)
        {
            Pattern = &Candidate;
            break;
        }
    }

    const FTransform MeshSpace = Garment.GetComponentTransform();
    const auto Bone = [&](FName Name) { return MeshSpace.InverseTransformPosition(Body.GetBoneLocation(Name)); };
    const FVector Hip = Bone(TEXT("pelvis")), Neck = Bone(TEXT("neck_01"));
    const FVector ShoulderL = Bone(TEXT("upperarm_l")), ShoulderR = Bone(TEXT("upperarm_r"));
    const FVector Up = (Neck - Hip).GetSafeNormal();
    const FVector Right = FVector::VectorPlaneProject(ShoulderR - ShoulderL, Up).GetSafeNormal();
    const FVector Front = FVector::CrossProduct(Right, Up).GetSafeNormal();
    if (Front.IsNearlyZero()) return;

    const double Width = FMath::Clamp(FVector::Distance(ShoulderL, ShoulderR) * .54, 17.0, 25.0) * Pattern->Ease;
    const double Depth = Width * .70;
    const FVector Chest = FMath::Lerp(Hip, Neck, .75);
    const FVector Waist = FMath::Lerp(Hip, Neck, .27);
    const FVector Thighs = (Bone(TEXT("calf_l")) + Bone(TEXT("calf_r"))) * .5;
    const FVector Hem = Hip + (Thighs - Hip).GetSafeNormal() * Pattern->Hem;
    const auto Tone = [](FColor Color) { return FLinearColor::FromSRGBColor(Color); };
    const FLinearColor Fabric = Tone(Pattern->Fabric) * (.86 + (Variation % 9) * .035);
    const FLinearColor Pants = Tone(Pattern->Trousers);
    const FLinearColor Trim = Tone(Pattern->Trim);
    const bool bCoat = Pattern->Cut == ECut::Scholar || Pattern->Cut == ECut::Rider;
    FClothMesh Mesh;

    const FRing Top[] = {
        {Hem, Width * (bCoat ? 1.23 : 1.19), Depth * (bCoat ? 1.28 : 1.12)},
        {Hip, Width * 1.12, Depth * 1.13},
        {Waist, Width * .90, Depth * .98},
        {Chest, Width, Depth * 1.08},
        {FMath::Lerp(Hip, Neck, .93), Width * 1.07, Depth * .93},
        {Neck + Up * 3, Width * .37, Depth * .49},
    };
    Mesh.Tube(Top, Right, Fabric, false, Up);

    const FName Limb[][7] = {
        {TEXT("upperarm_l"), TEXT("lowerarm_l"), TEXT("hand_l"), TEXT("thigh_l"),
         TEXT("calf_l"), TEXT("foot_l"), TEXT("ball_l")},
        {TEXT("upperarm_r"), TEXT("lowerarm_r"), TEXT("hand_r"), TEXT("thigh_r"),
         TEXT("calf_r"), TEXT("foot_r"), TEXT("ball_r")},
    };
    for (const auto& Names : Limb)
    {
        const FVector Shoulder = Bone(Names[0]), Elbow = Bone(Names[1]), Wrist = Bone(Names[2]);
        const FVector Foot = Bone(Names[5]), Toe = Bone(Names[6]);
        const FVector Leg = Bone(Names[3]), Knee = Bone(Names[4]);
        const FVector SleeveEnd = Pattern->Sleeve < .5f
            ? FMath::Lerp(Shoulder, Elbow, Pattern->Sleeve * 1.7)
            : FMath::Lerp(Elbow, Wrist, (Pattern->Sleeve - .5) * 1.87);
        const FVector SleeveMid = Pattern->Sleeve < .5f ? FMath::Lerp(Shoulder, SleeveEnd, .53) : Elbow;
        const double SleeveWidth = Width * .33;
        const FRing Sleeve[] = {
            {FMath::Lerp(Shoulder, Chest, .29), SleeveWidth * 1.38, SleeveWidth * 1.28},
            {FMath::Lerp(Shoulder, SleeveMid, .52), SleeveWidth, SleeveWidth},
            {SleeveMid, SleeveWidth * .80, SleeveWidth * .83},
            {SleeveEnd, SleeveWidth * .65, SleeveWidth * .73},
        };
        Mesh.Tube(Sleeve, Front, Pattern->Cut == ECut::Field ? Pants : Fabric);
        const FRing Trousers[] = {
            {FMath::Lerp(Leg, Hip, .36) + Up * 6, Width * .48, Depth * .89},
            {FMath::Lerp(Leg, Knee, .25), Width * .53, Depth * .87},
            {FMath::Lerp(Leg, Knee, .74), Width * .48, Depth * .73},
            {Knee, Width * .45, Depth * .69},
            {FMath::Lerp(Knee, Foot, .36), Width * .43, Depth * .68},
            {Foot + (Knee - Foot).GetSafeNormal() * 2, Width * .34, Depth * .52},
        };
        Mesh.Tube(Trousers, Right, Pants);
        const FVector ShoeAxis = (Toe - Foot).GetSafeNormal();
        const FRing Shoe[] = {
            {Foot - ShoeAxis * 7 - Up * 3, Width * .24, 5.8},
            {FMath::Lerp(Foot, Toe, .52) - Up * 1, Width * .29, 6.5},
            {Toe - Up * .3, Width * .30, 5.0},
            {Toe + ShoeAxis * 8 + Up * 1.1, Width * .26, 4.5},
            {Toe + ShoeAxis * 11 + Up * 1.5, Width * .17, 3.4},
        };
        Mesh.Tube(Shoe, Right, Pants * .66f, true);
    }

    // Outline the opening and add recognisable pieces of each cut as geometry.
    const FVector Neckline = Neck - Up * 1 + Front * (Depth * .77 + .55);
    const FVector ChestFront = Chest + Front * (Depth * 1.1 + 1);
    const FVector WaistFront = Waist + Front * (Depth * .96 + 1);
    const FVector HemFront = Hem + Front * (Depth * (bCoat ? 1.28 : 1.12) + 1);
    const auto Band = [&](FVector A, FVector B, double Half, const FLinearColor& Color)
    {
        Mesh.Panel(A - Right * Half, A + Right * Half, B + Right * Half, B - Right * Half, Front, Color);
    };
    if (Pattern->Cut == ECut::Blazer || Pattern->Cut == ECut::Cardigan || bCoat)
    {
        const FVector Peak = Pattern->Cut == ECut::Scholar ? WaistFront + Right * 8 : WaistFront;
        for (double Sign : {-1.0, 1.0})
        {
            Mesh.Panel(Neckline + Right * Sign * 7, Neckline + Right * Sign * 13 - Up * 5,
                ChestFront + Right * Sign * 7, Peak + Right * Sign * 2, Front, Trim * .78f);
        }
        Band(Peak, HemFront, 1.6, Fabric * .57f);
    }
    if (Pattern->Cut == ECut::Hoodie)
    {
        const FRing Hood[] = {
            {Neck - Front * 7 - Up * 8, 9, 6},
            {Neck - Front * 8, 12, 7.5},
            {Neck - Front * 5 + Up * 4, 9.5, 6},
        };
        Mesh.Tube(Hood, Right, Fabric * .75f);
        for (double Sign : {-1.0, 1.0})
        {
            const FVector Bend = FMath::Lerp(Chest, Neck, .65) + Front * (Depth * .98 + 1) + Right * Sign * 3.5;
            Band(Neckline + Right * Sign * 3, Bend, .46, Trim);
            Band(Bend, ChestFront + Right * Sign * 4 - Up * (Sign == 1 ? 7 : 5), .46, Trim);
        }
        for (const double Sign : {-1.0, 1.0})
        {
            const FVector Pocket = WaistFront + Right * Sign * 7 - Front * .7;
            Band(Pocket + Right * Sign * 3 + Up * 4, Pocket - Up * 4, .55, Fabric * .73f);
        }
    }
    if (Pattern->Cut == ECut::Field)
    {
        for (double Sign : {-1.0, 1.0})
        {
            const FVector Pocket = ChestFront + Right * Sign * 8 - Front * 1.2;
            Band(Pocket + Up * 1, Pocket - Up * 8, 5, Trim * .68f);
        }
    }
    if (Pattern->Cut == ECut::Apron)
    {
        Band(ChestFront - Up * 3, WaistFront, Width * .48, Trim);
        Band(WaistFront, HemFront - Up * 16, Width * .78, Trim);
    }
    if (bCoat)
        Band(WaistFront + Up * 2.2, WaistFront - Up * 2.2, Width * .81, Trim * .69f);

    FProcMeshSection* Previous = Garment.GetProcMeshSection(0);
    if (Previous && Previous->ProcVertexBuffer.Num() == Mesh.Vertices.Num())
        Garment.UpdateMeshSection_LinearColor(0, Mesh.Vertices, Mesh.Normals, Mesh.UV, Mesh.Colors, Mesh.Tangents, false);
    else
        Garment.CreateMeshSection_LinearColor(0, Mesh.Vertices, Mesh.Indices, Mesh.Normals, Mesh.UV,
            Mesh.Colors, Mesh.Tangents, false, false);
}
