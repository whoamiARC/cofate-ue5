// Locations are measured in metres, in the same coordinates as each room plan.
// Every scene has its own support facilities and circulation profile.
export const sceneDetails = {
  "compact-loft-dorm": [
    ["air-conditioner", 0, -2.66, 0, 2.62],
    ["window-textile", -1.31, -2.58, 0, 1.85], ["window-textile", 1.31, -2.58, 0, 1.85],
    ["outlet", -1.78, -.85, 1, .96], ["outlet", -1.78, 1.35, 1, .96],
    ["outlet", 1.78, -.85, -1, .96], ["outlet", 1.78, 1.35, -1, .96],
    ["light-strip", 0, -.85, 1, 2.46], ["light-strip", 0, 1.26, 1, 2.46],
  ],
  "twin-dorm": [
    ["air-conditioner", .7, -2.28, 0, 2.52], ["window-textile", -1.32, -2.25, 0, 1.69],
    ["outlet", -.84, -2.29, 0, 1.03], ["outlet", .84, -2.29, 0, 1.03],
    ["art-frame", -1.76, 1.02, 1, 1.66], ["switch", .38, 2.34, 2, 1.11],
  ],
  "lecture-room": [
    ["directory", -4.47, -2.3, 1, 1.52], ["light-strip", -2.65, -2.8, 1, 2.7],
    ["light-strip", 2.65, .25, 1, 2.7], ["fire-point", 4.45, 4.83, -1, .42],
    ["equipment-locker", -3.91, -5.25],
  ],
  library: [
    ["returns-cart", -6.23, 1.56, 1], ["directory", -6.58, 2.96, 1, 1.66],
    ["print-station", -1.75, 4.89, 2], ["bottle-filler", 5.94, -2.97, -1],
    ["light-strip", -2.5, -.7, 1, 2.78], ["light-strip", 2.6, -.7, 1, 2.78],
  ],
  "design-studio": [
    ["notice-board", -4.87, -.04, 1, 1.62], ["gear-cart", 4.56, 1.19, 1],
    ["fire-point", 4.84, 2.48, -1, .45], ["light-strip", 0, .12, 0, 2.78],
    ["print-station", .31, -3.6],
  ],
  "science-lab": [
    ["lab-hood", -4.72, -1.76, 1], ["gear-cart", 4.81, -1.5, -1],
    ["duct", -4.1, -1.75, 0, 2.48], ["duct", -2.4, -1.75, 0, 2.48],
    ["fire-point", 4.97, 2.78, -1, .43], ["notice-board", -5.08, 2.74, 1, 1.65],
  ],
  "student-cafe": [
    ["coffee-station", -3.84, -.88, 1], ["recycling", 3.91, 3.09, 2],
    ["directory", -4.51, 1.49, 1, 1.78], ["art-frame", -2.2, -3.59, 0, 1.94],
    ["light-strip", 1.4, -1.04, 0, 2.4],
  ],
  "open-office": [
    ["print-station", 8.8, .2, -1], ["coffee-station", -8.45, 3.03, 1],
    ["parcel-locker", -7.17, -5.93], ["directory", -9.32, 1.5, 1, 1.64],
    ["light-strip", -.9, -2.9, 1, 2.88], ["light-strip", -.9, 1.75, 1, 2.88],
    ["fire-point", 9.21, 4.7, -1, .43],
  ],
  "meeting-room": [
    ["print-station", .9, 2.83, 2], ["outlet", -3.87, .37, 1, .42],
    ["light-strip", -.77, 0, 1, 2.53], ["light-strip", .77, 0, 1, 2.53],
    ["art-frame", -2.32, -3.26, 0, 1.65],
  ],
  "engineering-lab": [
    ["equipment-locker", 5.98, .16, -1], ["gear-cart", -5.78, .6, 1],
    ["cable-tray", 0, -.28, 0, 2.65], ["cable-tray", 1.7, -.28, 0, 2.65],
    ["light-strip", -2.42, -.34, 1, 2.55], ["fire-point", -6.23, 2.88, 1, .42],
  ],
  "sales-office": [
    ["directory", -6.07, 1.91, 1, 1.54], ["print-station", .1, -3.63],
    ["coffee-station", 5.72, 2.99, -1], ["art-frame", -6.06, -.05, 1, 1.85],
  ],
  "finance-office": [
    ["print-station", -2.11, 2.91, 2], ["equipment-locker", 4.29, 2.63, -1],
    ["directory", -4.51, .8, 1, 1.51], ["light-strip", 0, -1.25, 0, 2.6],
  ],
  "production-studio": [
    ["equipment-locker", 5.57, -2.52, -1], ["gear-cart", 4.4, -3.45],
    ["cable-tray", -1.7, -1.43, 0, 2.63], ["cable-tray", 0, -1.43, 0, 2.63],
    ["light-strip", 0, -2.61, 0, 2.35], ["fire-point", -5.85, 2.79, 1, .42],
  ],
  "civic-square": [
    ["street-light", -10, 3.35], ["street-light", 10, 3.35], ["wayfinding", 6.8, -3.4],
    ["bike-rack", -10.75, 5.2, 1], ["recycling", 10, 5.8, 2], ["crossing", 0, 8.03, 1],
  ],
  "market-street": [
    ["street-light", -8.76, -2.05], ["street-light", 8.8, 2.09],
    ["recycling", 8.66, -4.7], ["loading-pallet", -8.53, -4.93],
    ["wayfinding", -8.71, 3.16], ["bike-rack", 7.7, 4.75, 2],
  ],
  "transit-stop": [
    ["street-light", -6.23, -3.42], ["street-light", 6.61, -3.42],
    ["wayfinding", 5.33, -2.95], ["recycling", 2.63, -3.05],
    ["tactile-strip", -3.3, -.8, 1], ["crossing", -7.2, .72],
  ],
  "housing-block": [
    ["parcel-locker", 2.36, -4.22], ["bike-rack", -7.47, -2.57],
    ["street-light", -4.31, 1.67], ["street-light", 5.06, 2.58],
    ["recycling", -7.8, 4.41], ["tactile-strip", 0, 6.16, 1],
  ],
  "industrial-park": [
    ["loading-pallet", -6.97, -1.77], ["loading-pallet", 6.9, -1.57],
    ["wayfinding", -9.77, 3.16], ["street-light", -9.8, 5.95],
    ["street-light", 8.91, 5.86], ["crossing", -.47, 4.65, 1],
  ],
  "urban-garden": [
    ["street-light", -3.98, -.1], ["street-light", 7.16, 2.31],
    ["wayfinding", -2.81, 6.89], ["bottle-filler", 5.73, 1.12, 1],
    ["recycling", -6.16, 5.38], ["bike-rack", .1, 7.47],
  ],
  "family-living-room": [
    ["art-frame", -3.69, -.19, 1, 1.61], ["art-frame", -3.69, .63, 1, 1.61],
    ["window-textile", 2.35, -3.05, 0, 1.81], ["air-conditioner", .44, -3.07, 0, 2.55],
    ["outlet", .4, -3.09, 0, .54],
  ],
  "family-kitchen": [
    ["kitchen-line", 2.32, .92, -1], ["outlet", 2.57, -.69, -1, 1.13],
    ["outlet", .98, -2.11, 0, 1.14], ["duct", 1.63, -2.08, 0, 2.43],
  ],
  "home-bedroom": [
    ["window-textile", 1.51, -2.06, 0, 1.78], ["air-conditioner", -.91, -2.08, 0, 2.41],
    ["art-frame", -2.32, -.53, 1, 1.55], ["outlet", -2.33, -1.1, 1, .6],
  ],
  "home-study": [
    ["notice-board", -2.34, -.85, 1, 1.51], ["light-strip", .88, -1.15, 0, 2.4],
    ["outlet", .96, -2.14, 0, .97], ["window-textile", 1.65, -2.11, 0, 1.73],
  ],
  "family-dining": [
    ["coffee-station", 2.83, .27, -1], ["art-frame", -3.2, -.96, 1, 1.54],
    ["window-textile", 2.38, -2.64, 0, 1.77], ["light-strip", .12, .42, 0, 2.18],
  ],
  "home-workshop": [
    ["gear-cart", 2.89, -1.35], ["fire-point", -3.65, 1.61, 1, .43],
    ["notice-board", 3.60, -.23, -1, 1.63], ["outlet", 3.62, .85, -1, 1.15],
    ["light-strip", -2.66, .18, 1, 2.42],
  ],
  "neighborhood-clinic": [
    ["medical-supply", 4.42, -1.84, -1], ["recycling", 2.39, 2.89, 2],
    ["directory", -4.83, -.77, 1, 1.64], ["fire-point", -4.82, 2.74, 1, .43],
    ["light-strip", 2.89, .09, 0, 2.62],
  ],
  "pocket-plaza": [
    ["street-light", -3.98, 2.82], ["street-light", 4.25, 2.86],
    ["recycling", 5, -1.96], ["bike-rack", 4.68, 4.22], ["tactile-strip", .08, 5.15, 1],
  ],
  "campus-canteen": [
    ["kitchen-line", -7.32, -2.61, 1], ["gear-cart", 7.21, -3.83, -1],
    ["recycling", -6.53, 4.42, 2], ["bottle-filler", 7.36, 2.27, -1],
    ["directory", -7.79, 3.64, 1, 1.69], ["light-strip", 0, -.2, 1, 2.73],
  ],
  "lecture-theatre": [
    ["directory", -6.83, -3.52, 1, 1.62], ["fire-point", 6.78, 1.14, -1, .43],
    ["light-strip", -3.14, 1.67, 0, 2.95], ["light-strip", 3.14, 1.67, 0, 2.95],
    ["equipment-locker", 5.87, -6.54],
  ],
  "campus-square": [
    ["bike-rack", -8.41, 4.75, 1], ["bike-rack", 8.45, 4.75, -1],
    ["street-light", -8.72, .35], ["street-light", 8.72, .35],
    ["wayfinding", 5.75, -3.45], ["recycling", -9.64, 2.45],
  ],
  "sports-hall": [
    ["equipment-locker", -15.12, 8.77, 2], ["gear-cart", 15.78, 7.53, -1],
    ["bottle-filler", -16.55, -6.17, 1], ["directory", -16.83, -.43, 1, 2.06],
    ["light-strip", -3.2, .1, 0, 3.08], ["light-strip", 3.2, .1, 0, 3.08],
  ],
  "convenience-store": [
    ["recycling", 2.65, 2.59, 2], ["coffee-station", 2.88, .62, -1],
    ["directory", -3.31, 1.21, 1, 1.66], ["fire-point", -3.28, 2.02, 1, .42],
  ],
  supermarket: [
    ["loading-pallet", -8.61, -4.27, 1], ["gear-cart", 8.88, -4.0, -1],
    ["wayfinding", -6.12, 5.89], ["recycling", 7.71, 6.42, 2],
    ["light-strip", -3.5, .17, 1, 2.91], ["light-strip", 3.5, .17, 1, 2.91],
  ],
  "metro-station": [
    ["fare-machine", -5.86, 4.28, 2], ["fare-machine", -4.96, 4.28, 2],
    ["wayfinding", 8.6, 2.72, -1], ["tactile-strip", .13, -4.45, 1],
    ["tactile-strip", 2.19, -4.45, 1], ["recycling", -8.90, -1.87, 1],
  ],
  "startup-studio": [
    ["coffee-station", 5.99, 1.34, -1], ["print-station", -5.82, -4.31],
    ["notice-board", -6.74, -.77, 1, 1.67], ["light-strip", -1.94, -2.18, 0, 2.62],
  ],
  "data-center": [
    ["equipment-locker", 5.91, 3.42, -1], ["recycling", .35, 3.74, 2],
    ["cable-tray", -3.42, -.96, 0, 2.71], ["cable-tray", -1.71, -.96, 0, 2.71],
    ["cable-tray", 0, -.96, 0, 2.71], ["cable-tray", 1.71, -.96, 0, 2.71],
    ["cable-tray", 3.42, -.96, 0, 2.71], ["fire-point", -6.53, 2.86, 1, .43],
  ],
};

export const enclosed = new Set(["data-center", "metro-station", "production-studio", "lecture-theatre"]);
