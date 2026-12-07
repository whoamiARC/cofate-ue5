import { assembly } from "./v6_furnishings.mjs";

// Wall fittings are mounted in cutaway rooms. Floor equipment supplies its own
// footprint instead of blocking the whole projected volume of an overhang.
export function fixture(kind, name) {
  const { group, b, c, o } = assembly(name);
  let footprint;
  switch (kind) {
    case "air-conditioner":
      b("cream", 0, 0, 0, .9, .25, .21);
      b("white", 0, .018, .111, .85, .166, .023);
      b("dark", 0, -.071, .12, .78, .027, .017);
      for (let i = 0; i < 4; i++) b("stone", 0, -.082 + i * .008, .132, .73, .002, .006);
      b("signal", .31, -.012, .126, .025, .007, .003);
      break;
    case "outlet":
    case "switch":
      b("white", 0, 0, 0, .116, .091, .012);
      for (const x of [-.028, .028]) b("slate", x, 0, .007, .027, .039, .003);
      break;
    case "notice-board":
    case "directory":
      b("iron", 0, 0, 0, 1.11, .69, .037);
      b(kind === "directory" ? "teal" : "wood", 0, 0, .025, 1.06, .64, .025);
      for (let i = 0; i < 5; i++) {
        const x = -.395 + (i % 4) * .246, y = .092 - .255 * Math.floor(i / 4);
        b(i === 0 ? "linen" : "cream", x, y, .046, .18, .23, .007);
        for (let j = 0; j < 3; j++) b("slate", x, y + .047 - .048 * j, .052, .11 - j * .017, .011, .004);
      }
      break;
    case "duct":
    case "cable-tray":
      b("stone", 0, 0, 0, 1.7, .16, .25);
      for (const x of [-.7, -.35, 0, .35, .7]) b("iron", x, 0, 0, .022, .175, .27);
      if (kind === "duct") b("slate", 0, -.089, .01, .8, .022, .2);
      break;
    case "light-strip":
      b("slate", 0, .014, 0, 1.44, .055, .13);
      b("cream", 0, -.014, 0, 1.36, .018, .107);
      break;
    case "fire-point":
      b("white", 0, .56, 0, .29, .26, .03);
      b("brickred", 0, .56, .018, .20, .077, .008);
      c("brickred", 0, .08, .065, .18, .35, .18);
      c("iron", 0, .288, .068, .09, .1, .09);
      b("iron", .083, .185, .105, .045, .22, .031);
      break;
    case "window-textile":
      b("iron", 0, .655, 0, 1.18, .029, .028);
      for (let i = 0; i < 13; i++) {
        const x = -.516 + i * .086;
        b(i % 2 ? "linen" : "slate", x, 0, Math.sin(i * 1.58) * .042, .087, 1.29, .035);
      }
      break;
    case "art-frame":
      b("wood", 0, 0, 0, .66, .53, .04);
      b("cream", 0, 0, .026, .61, .48, .018);
      b("slate", 0, .012, .037, .48, .35, .007);
      o("linen", -.062, .047, .038, .26, .092, .01);
      b("teal", .032, -.103, .039, .42, .078, .01);
      break;
    case "gear-cart":
    case "returns-cart":
      footprint = [.72, .49];
      for (const x of [-.31, .31]) for (const z of [-.19, .19]) {
        c("iron", x, .06, z, .1, .11, .1);
        b("slate", x, .54, z, .036, 1, .036);
      }
      for (const y of [.26, .56, .84]) b("iron", 0, y, 0, .72, .04, .49);
      for (let i = 0; i < 5; i++) b(i % 2 ? "clay" : "linen", -.26 + i * .13, .936, .02, .105, .16, .3);
      break;
    case "kitchen-line":
    case "coffee-station":
    case "print-station":
    case "medical-supply": {
      footprint = [1.28, .54];
      b("slate", 0, .41, 0, 1.24, .82, .52);
      b("stone", 0, .854, 0, 1.28, .062, .54);
      for (const x of [-.33, .33]) {
        b("cream", x, .43, .267, .56, .70, .025);
        b("iron", x, .72, .289, .18, .022, .02);
      }
      if (kind === "kitchen-line") {
        b("dark", -.18, .893, .02, .6, .014, .39);
        for (const x of [-.33, -.043]) for (const z of [-.077, .11]) c("slate", x, .91, z, .148, .024, .148);
        b("wood", .42, .903, .03, .31, .024, .26);
      } else {
        const isMedical = kind === "medical-supply";
        b(isMedical ? "cream" : "dark", -.23, 1.013, -.023, .52, .26, .34);
        b("slate", -.23, 1.03, .151, .39, .11, .021);
        for (let i = 0; i < 3; i++) c(i === 0 ? "teal" : "cream", .17 + i * .14, .97, .02, .086, .16, .086);
      }
      break;
    }
    case "lab-hood":
      footprint = [1.6, .76];
      b("cream", 0, .46, 0, 1.58, .92, .76);
      b("iron", 0, .94, 0, 1.59, .048, .75);
      b("slate", 0, 1.43, -.34, 1.56, 1.02, .069);
      for (const x of [-.76, .76]) b("cream", x, 1.48, 0, .076, 1.05, .73);
      b("cream", 0, 2.02, 0, 1.60, .24, .76);
      b("glass", 0, 1.69, .35, 1.45, .40, .024);
      b("iron", 0, 1.48, .372, 1.39, .041, .036);
      c("linen", -.36, 1.09, -.19, .09, .238, .09);
      c("slate", .28, 1.07, -.17, .14, .2, .14);
      break;
    case "parcel-locker":
    case "equipment-locker":
      footprint = [1.38, .54];
      b("iron", 0, .92, 0, 1.38, 1.84, .54);
      for (let column = 0; column < 3; column++) for (let row = 0; row < (kind === "parcel-locker" ? 5 : 2); row++) {
        const h = kind === "parcel-locker" ? .325 : .824;
        const x = -.445 + column * .445, y = .13 + (row + .5) * h;
        b(column === 1 ? "slate" : "teal", x, y, .276, .428, h - .022, .031);
        b("iron", x + .139, y + .01, .296, .064, .028, .017);
      }
      break;
    case "bottle-filler":
      footprint = [.62, .39];
      b("iron", 0, .61, 0, .62, 1.22, .39);
      b("stone", 0, .90, .077, .48, .05, .31);
      b("dark", 0, 1.095, .199, .36, .29, .016);
      b("teal", 0, 1.35, .108, .62, .3, .17);
      break;
    case "recycling":
      footprint = [.96, .45];
      for (const [i, tone] of ["slate", "teal", "iron"].entries()) {
        const x = (i - 1) * .32;
        b(tone, x, .37, 0, .304, .73, .43);
        b("dark", x, .73, -.025, .20, .035, .2);
        b("linen", x, .51, .218, .09, .08, .009);
      }
      break;
    case "wayfinding":
    case "fare-machine":
      footprint = [.65, .40];
      b("iron", 0, .82, 0, .61, 1.64, .37);
      b("slate", 0, 1.27, .19, .48, .54, .04);
      b("linen", 0, 1.28, .218, .41, .42, .022);
      for (let i = 0; i < 5; i++) b(i % 2 ? "teal" : "gold", 0, 1.42 - i * .061, .234, .28, .018, .004);
      b("dark", 0, .91, .205, .24, .035, .024);
      break;
    case "bike-rack":
      footprint = [1.46, .58];
      for (const x of [-.63, -.2, .22, .64]) {
        c("iron", x, .31, -.25, .052, .62, .052);
        c("iron", x, .31, .25, .052, .62, .052);
        b("iron", x, .62, 0, .052, .05, .54);
      }
      break;
    case "street-light":
      footprint = [.2, .2];
      c("stone", 0, .07, 0, .20, .14, .20);
      c("iron", 0, 1.62, 0, .085, 3.24, .085);
      b("iron", 0, 3.21, .27, .075, .076, .58);
      b("dark", 0, 3.17, .51, .25, .103, .29);
      b("cream", 0, 3.109, .51, .20, .025, .23);
      break;
    case "loading-pallet":
      footprint = [1.24, .86];
      for (const z of [-.35, 0, .35]) b("wood", 0, .065, z, 1.24, .13, .105);
      for (const x of [-.51, -.26, 0, .26, .51]) b("oak", x, .143, 0, .18, .035, .86);
      for (let row = 0; row < 2; row++) for (const x of [-.27, .27]) {
        b(row ? "wood" : "oak", x, .32 + row * .31, 0, .49, .31, .65);
        b("linen", x + .11, .34 + row * .31, .33, .13, .07, .008);
      }
      break;
    case "crossing":
    case "tactile-strip":
      for (let i = 0; i < 7; i++) b(kind === "crossing" ? "white" : "gold", 0, .022, -.78 + i * .26, 1.8, .009, .123);
      break;
    default:
      throw new Error(`Unknown fixture ${kind}`);
  }
  return { group, footprint };
}
