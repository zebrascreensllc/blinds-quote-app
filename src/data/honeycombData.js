// Honeycomb blinds: the supplier's 2027 wholesale price list (Qingyuan Leyou,
// "Honeycomb Blinds Price List - Wholesale - 2027", valid 2027-01-01 to
// 2027-12-31). USD per sq m, blind only (no freight). The price depends on the
// honeycomb TYPE as well as the fabric. null = the supplier doesn't make that
// fabric in that type. Cord, beaded chain and cordless all cost the same.
// Not included: the latch-lock prices (a different system the app doesn't sell).
//
// [fabric name, Standard, Top to Bottom, Day & Night, fabric numbers]
const ROWS = [
  ['26 mm Plain Semi-blackout', 19.85, 27.92, 39.46, '93020A 93020B 93020C 93020D 93020E 93020F 93020G 93020I 93020L 93020M 93020N 93020O 93020P 93020Q 93020R 93020S 93020T 93020U'],
  ['26 mm Fabric-weave Semi-blackout', 20.69, 28.77, 40.31, '93035A 93035B 93035C 93035D 93035E 93035F'],
  ['26 mm Metallic Sheer', 29.69, null, null, '93033A 93033B'],
  ['26 mm Blackout', 20.69, 28.77, 40.31, '93021A 93021B 93021C 93021E 93021F 93021G 93021H 93021M 93021N 93021O 93021Q 93021R 93021S 93021T 93021U 93021V 93021W'],
  ['26 mm Fabric-weave Blackout', 22.92, 31, 42.54, '93036A 93036B 93036C 93036D 93036E'],
  ['26 mm Plain Sheer', 22.92, null, null, '93020H 93020J 93020K'],
  ['26 mm Silver-backed Semi-blackout', 24.77, 32.85, 44.38, '93034A 93034B 93034C'],
  ['26 mm Silver-backed Blackout', 27.46, 35.54, 47.08, '93034D 93034E 93034F'],
  ['38 mm Satin-weave Semi-blackout', 21.92, 31.69, 43.77, '93042A 93042B 93042C 93042D 93042F 93042G 93042I 93042J 93042K'],
  ['38 mm Satin-weave Blackout', 22.69, 32.46, 44.54, '93043A 93043B 93043C 93043D 93043F 93043G 93043I 93043J 93043K'],
  ['38 mm Bamboo-weave Semi-blackout', 23.46, 33.23, 45.31, '93053A 93053B 93053C 93053D 93053E'],
  ['38 mm Bamboo-weave Blackout', 24.77, 34.54, 46.62, '93054A 93054B 93054C 93054D 93054E'],
  ['38 mm Middle-hole Ultra-fine Semi-blackout', 27.92, 37.69, 49.77, '93022A 93022B 93022C 93022D 93022E'],
  ['38 mm Middle-hole Ultra-fine Blackout', 29.23, 39, 51.08, '93023A 93023B 93023C 93023D 93023E'],
  ['38 mm Satin-weave Middle-hole Semi-blackout', 30.62, 40.38, 52.46, '93055A 93055B'],
  ['38 mm Satin-weave Middle-hole Blackout', 31.54, 41.31, 53.38, '93056A 93056B'],
  ['45 mm Plain Semi-blackout', 21.15, 30.92, 43, '93025A 93025B 93025C 93025D 93025G'],
  ['45 mm Plain Blackout', 22.69, 32.46, 44.54, '93024A 93024B 93024C 93024D 93024E'],
  ['38 / 45 mm Plain Sheer', 26.77, null, null, '93066A 93066B'],
  ['38 mm Linen-look Sheer', 37.46, 47.23, null, '93066C 93066D'],
  ['38 mm Linen-look Semi-blackout', 33.77, 43.54, 55.62, '93057A 93057B 93057C 93057D 93057E 93057F'],
  ['38 mm Linen-look Semi-blackout', 38.31, 48.08, 60.15, '93057G'],
  ['38 mm Linen-look Blackout', 39.62, 49.38, 61.46, '93057H'],
  ['38 mm Plain-weave Brushed Woven Semi-blackout', 25.69, 35.46, 47.54, '93058A 93058B'],
  ['38 mm Plain-weave Brushed Woven Blackout', 27.54, 37.31, 49.38, '93059A 93059B'],
  ['38 mm Fine-texture Middle-hole Woven Semi-blackout', 39.62, 49.38, 61.46, '93044E 93044F'],
  ['38 mm Fine-texture Middle-hole Woven Blackout', 40.92, 50.69, 62.77, '93045E 93045F'],
  ['38 mm Middle-hole Woven Semi-blackout', 36.46, 46.23, 58.31, '93044A 93044B 93044C 93044D'],
  ['38 mm Middle-hole Woven Blackout', 37.85, 47.62, 59.69, '93045A 93045B 93045C 93045D'],
  ['38 mm Fine-texture Woven Semi-blackout', 31.92, 41.69, 53.77, '93060A 93060B 93060C 93060D 93060E 93060F'],
  ['38 mm Fine-texture Woven Blackout', 33.77, 43.54, 55.62, '93061A 93061B 93061C 93061D 93061E 93061F'],
  ['45 mm Woven Semi-blackout', 31.54, 41.31, 53.38, '93040D 93040E 93040F 93040G'],
  ['45 mm Woven Blackout', 32, 41.77, 53.85, '93041D 93041E 93041F 93041G'],
  ['45 mm Middle-hole Peanut-shell Semi-blackout', 32, 41.77, 53.85, '93064A 93064B 93064C'],
  ['45 mm Middle-hole Peanut-shell Blackout', 33.77, 43.54, 55.62, '93065A 93065B 93065C'],
];

// One entry per fabric number, in the same shape as the other blind types in
// pricingData.js (number / manual / cordless), plus the two extra types.
export const HONEYCOMB_FABRICS = ROWS.flatMap(([name, standard, topDown, dayNight, numbers]) => (
  numbers.split(' ').map(number => ({ number, name, manual: standard, cordless: standard, topDown, dayNight }))
));
