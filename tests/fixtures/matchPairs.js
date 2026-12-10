/**
 * Labelled lost/found pairs for the matching evaluation.
 *
 * Each pair carries a human judgement (`sameItem`) made from the text a student would
 * actually write. The negatives are deliberately hard: same category, same building,
 * same day. Anything can separate two black umbrellas on a rainy Tuesday except detail.
 *
 * `t(hours)` places a timestamp relative to a fixed origin so the set is reproducible.
 */
const ORIGIN = Date.parse('2026-12-01T09:00:00.000Z');
const t = (hours) => new Date(ORIGIN + hours * 3600 * 1000).toISOString();

const pair = (sameItem, note, lost, found) => ({ sameItem, note, lost, found });

export const MATCH_PAIRS = [
  // ---- True matches -------------------------------------------------------
  pair(true, 'same phone, adjacent zone, two hours apart',
    { title: 'OnePlus Nord dark grey', description: 'Dark grey OnePlus Nord in a clear TPU case, dog wallpaper on the lock screen.', category: 'phones', location: 'Academic Block A', dateTime: t(0) },
    { title: 'Dark grey OnePlus phone', description: 'Found a dark grey OnePlus smartphone in a transparent case near the lab benches.', category: 'phones', location: 'Innovation Lab', dateTime: t(2) }),

  pair(true, 'same earbuds case, distinctive sticker in both texts',
    { title: 'Black JBL earbuds case with red sticker', description: 'Matte black JBL wireless earbuds charging case, small red sticker on the lid.', category: 'earbuds', location: 'Central Library', dateTime: t(24) },
    { title: 'Black earbuds case, red sticker', description: 'Found a matte black JBL earbuds charging case with a red sticker on a study table.', category: 'earbuds', location: 'Central Library', dateTime: t(26) }),

  pair(true, 'wording differs completely, object does not',
    { title: 'Blue Hydro Flask bottle', description: 'Navy blue insulated steel water bottle, dented near the base, sticker of a mountain.', category: 'water_bottles', location: 'Sports Complex', dateTime: t(48) },
    { title: 'Dark blue metal flask', description: 'Picked up a dark blue steel vacuum flask with a mountain decal and a dent at the bottom.', category: 'water_bottles', location: 'Sports Complex', dateTime: t(51) }),

  pair(true, 'same wallet, one day gap',
    { title: 'Brown leather wallet', description: 'Brown bifold leather wallet, stitching coming loose on the right edge, campus ID inside.', category: 'wallets', location: 'Canteen & Food Court', dateTime: t(72) },
    { title: 'Brown bifold wallet', description: 'Found a brown leather bifold wallet with loose stitching, contains a student ID card.', category: 'wallets', location: 'Canteen & Food Court', dateTime: t(90) }),

  pair(true, 'laptop charger with a named tag',
    { title: 'Dell 65W charger', description: 'Dell laptop charger, 65W, black cable with a strip of yellow tape near the brick.', category: 'laptop_chargers', location: 'Academic Block B', dateTime: t(96) },
    { title: 'Black Dell power adapter', description: 'Dell 65W power adapter left under a desk, yellow tape wrapped around the cable.', category: 'laptop_chargers', location: 'Academic Block B', dateTime: t(99) }),

  pair(true, 'keys described by the keychain, not the keys',
    { title: 'Keys with a red carabiner', description: 'Three keys on a red carabiner with a small brass bell attached.', category: 'keys', location: 'Hostel Block C', dateTime: t(120) },
    { title: 'Set of keys, red clip', description: 'Found keys clipped to a red carabiner, there is a tiny bell on the ring.', category: 'keys', location: 'Hostel Block C', dateTime: t(123) }),

  pair(true, 'textbook named by title and scribbles',
    { title: 'Operating Systems textbook', description: 'Galvin Operating System Concepts, 9th edition, name written in blue ink inside the cover.', category: 'books', location: 'Central Library', dateTime: t(144) },
    { title: 'OS Concepts book', description: 'Found Galvin Operating System Concepts 9th ed, someone has written their name in blue pen inside.', category: 'books', location: 'Central Library', dateTime: t(147) }),

  pair(true, 'id card, exact same person',
    { title: 'Campus ID card', description: 'NIAT SVYASA student ID card, lanyard is black with white lettering.', category: 'id_cards', location: 'Admin Block', dateTime: t(168) },
    { title: 'Student ID on a lanyard', description: 'Found a NIAT SVYASA student identity card on a black lanyard with white text.', category: 'id_cards', location: 'Admin Block', dateTime: t(170) }),

  pair(true, 'backpack with a torn strap',
    { title: 'Grey Wildcraft backpack', description: 'Grey Wildcraft backpack, left shoulder strap is torn and stitched back with black thread.', category: 'bags', location: 'Sports Complex', dateTime: t(192) },
    { title: 'Grey backpack, repaired strap', description: 'Found a grey Wildcraft rucksack, one strap has clearly been sewn back together.', category: 'bags', location: 'Sports Complex', dateTime: t(196) }),

  pair(true, 'umbrella with a broken rib',
    { title: 'Black folding umbrella', description: 'Black compact folding umbrella, one rib is bent and does not open fully.', category: 'umbrellas', location: 'Main Gate', dateTime: t(216) },
    { title: 'Black compact umbrella', description: 'Found a small black folding umbrella, one of the ribs is clearly bent.', category: 'umbrellas', location: 'Main Gate', dateTime: t(219) }),

  pair(true, 'cross-zone but same day, strong attributes',
    { title: 'Red Mi power bank', description: 'Red Mi 10000mAh power bank with a scratched logo on the front face.', category: 'phones', location: 'Innovation Lab', dateTime: t(240) },
    { title: 'Red power bank', description: 'Found a red Mi power bank, 10000mAh, the printed logo is scratched up.', category: 'phones', location: 'Academic Block A', dateTime: t(244) }),

  pair(true, 'same bottle, four day gap, still the same object',
    { title: 'Green Milton bottle', description: 'Green Milton steel bottle with a dent in the cap and a faded gym sticker.', category: 'water_bottles', location: 'Hostel Block C', dateTime: t(264) },
    { title: 'Green steel bottle', description: 'Found a green Milton flask, cap is dented, there is a worn out sticker on the side.', category: 'water_bottles', location: 'Hostel Block C', dateTime: t(360) }),

  pair(true, 'spectacles identified by the case',
    { title: 'Glasses in a maroon case', description: 'Black rimmed spectacles inside a hard maroon case with a cracked hinge.', category: 'bags', location: 'Central Library', dateTime: t(288) },
    { title: 'Spectacle case, maroon', description: 'Found black framed glasses in a maroon hard case, the hinge of the case is cracked.', category: 'bags', location: 'Central Library', dateTime: t(291) }),

  pair(true, 'same notebook, different words for the cover',
    { title: 'Spiral notebook, physics notes', description: 'A4 spiral notebook, orange cover, physics notes, roll number on the first page.', category: 'books', location: 'Academic Block B', dateTime: t(312) },
    { title: 'Orange spiral notebook', description: 'Found an A4 spiral bound notebook with an orange cover, full of physics notes.', category: 'books', location: 'Academic Block B', dateTime: t(315) }),

  pair(true, 'charger described by the brand only',
    { title: 'MacBook charger', description: 'Apple 61W USB-C charger, white brick with a frayed corner on the cable.', category: 'laptop_chargers', location: 'Innovation Lab', dateTime: t(336) },
    { title: 'White Apple USB-C charger', description: 'Found an Apple USB-C laptop charger, the cable is fraying where it meets the brick.', category: 'laptop_chargers', location: 'Innovation Lab', dateTime: t(339) }),

  pair(true, 'tote bag, same embroidered text',
    { title: 'Canvas tote with embroidery', description: 'Beige canvas tote bag with "READ MORE" embroidered in green thread.', category: 'bags', location: 'Central Library', dateTime: t(384) },
    { title: 'Beige tote bag', description: 'Found a beige canvas tote, it has READ MORE stitched on it in green.', category: 'bags', location: 'Central Library', dateTime: t(387) }),

  // ---- Hard negatives -----------------------------------------------------
  pair(false, 'two different black umbrellas on the same rainy day',
    { title: 'Black umbrella', description: 'Plain black long umbrella with a wooden handle.', category: 'umbrellas', location: 'Main Gate', dateTime: t(10) },
    { title: 'Black umbrella', description: 'Found a black compact folding umbrella with a plastic strap.', category: 'umbrellas', location: 'Main Gate', dateTime: t(12) }),

  pair(false, 'same brand of phone, different colour and case',
    { title: 'OnePlus Nord, blue', description: 'Blue OnePlus Nord with a blue silicone case and a cracked screen protector.', category: 'phones', location: 'Academic Block A', dateTime: t(30) },
    { title: 'OnePlus phone, black', description: 'Found a black OnePlus phone in a black leather flip cover, screen is pristine.', category: 'phones', location: 'Academic Block A', dateTime: t(33) }),

  pair(false, 'both steel bottles, nothing else in common',
    { title: 'Pink steel bottle', description: 'Pink Cello steel bottle, 750ml, no stickers.', category: 'water_bottles', location: 'Sports Complex', dateTime: t(40) },
    { title: 'Black steel bottle', description: 'Found a matte black 500ml steel bottle covered in band stickers.', category: 'water_bottles', location: 'Sports Complex', dateTime: t(43) }),

  pair(false, 'two wallets, different colour and contents',
    { title: 'Black card holder', description: 'Slim black leather card holder, only cards, no cash compartment.', category: 'wallets', location: 'Canteen & Food Court', dateTime: t(60) },
    { title: 'Brown wallet', description: 'Found a bulky brown bifold wallet with a coin pocket and photographs inside.', category: 'wallets', location: 'Canteen & Food Court', dateTime: t(63) }),

  pair(false, 'different textbooks for the same course',
    { title: 'Tanenbaum networks book', description: 'Computer Networks by Tanenbaum, 5th edition, heavily highlighted.', category: 'books', location: 'Central Library', dateTime: t(80) },
    { title: 'Kurose networks book', description: 'Found Computer Networking by Kurose and Ross, clean, no markings.', category: 'books', location: 'Central Library', dateTime: t(83) }),

  pair(false, 'found before it was lost, so it cannot be the same event',
    { title: 'Black JBL earbuds case', description: 'Matte black JBL earbuds case with a red sticker on the lid.', category: 'earbuds', location: 'Central Library', dateTime: t(200) },
    { title: 'Black JBL earbuds case', description: 'Found a matte black JBL earbuds case with a red sticker on the lid.', category: 'earbuds', location: 'Central Library', dateTime: t(100) }),

  pair(false, 'same description, opposite ends of a 14 day window',
    { title: 'Grey backpack', description: 'Grey Wildcraft backpack with a laptop sleeve inside.', category: 'bags', location: 'Hostel Block C', dateTime: t(0) },
    { title: 'Grey backpack', description: 'Found a grey Wildcraft backpack with a padded laptop sleeve.', category: 'bags', location: 'Hostel Block C', dateTime: t(600) }),

  pair(false, 'charger wattage and brand both differ',
    { title: 'HP 45W charger', description: 'HP laptop charger, 45W, blue tip connector.', category: 'laptop_chargers', location: 'Academic Block B', dateTime: t(110) },
    { title: 'Lenovo 135W charger', description: 'Found a Lenovo 135W gaming laptop adapter, rectangular tip.', category: 'laptop_chargers', location: 'Academic Block B', dateTime: t(113) }),

  pair(false, 'different categories entirely',
    { title: 'Blue water bottle', description: 'Blue steel insulated water bottle.', category: 'water_bottles', location: 'Sports Complex', dateTime: t(130) },
    { title: 'Blue umbrella', description: 'Found a blue folding umbrella.', category: 'umbrellas', location: 'Sports Complex', dateTime: t(133) }),

  pair(false, 'two sets of hostel keys with nothing distinguishing',
    { title: 'Hostel keys', description: 'Two keys on a plain steel ring.', category: 'keys', location: 'Hostel Block C', dateTime: t(150) },
    { title: 'Keys with blue tag', description: 'Found four keys on a ring with a blue plastic room tag numbered 214.', category: 'keys', location: 'Hostel Block C', dateTime: t(153) }),

  pair(false, 'ID cards of two different people',
    { title: 'Library card', description: 'Library membership card, blue, no photograph.', category: 'id_cards', location: 'Central Library', dateTime: t(180) },
    { title: 'Student ID card', description: 'Found a NIAT SVYASA student photo ID on a black lanyard.', category: 'id_cards', location: 'Central Library', dateTime: t(183) }),

  pair(false, 'earbuds, different brand and form factor',
    { title: 'White Apple AirPods', description: 'White AirPods Pro in a white charging case.', category: 'earbuds', location: 'Innovation Lab', dateTime: t(210) },
    { title: 'Black boAt earbuds', description: 'Found black boAt Airdopes in a matte black case with a blue LED.', category: 'earbuds', location: 'Innovation Lab', dateTime: t(213) }),

  pair(false, 'same colour tote, different print',
    { title: 'Beige tote bag', description: 'Beige canvas tote with a printed black cat on the front.', category: 'bags', location: 'Canteen & Food Court', dateTime: t(230) },
    { title: 'Beige tote bag', description: 'Found a beige canvas tote with a department logo screen printed on it.', category: 'bags', location: 'Canteen & Food Court', dateTime: t(233) }),

  pair(false, 'generic descriptions that should not be enough on their own',
    { title: 'Black notebook', description: 'A black notebook.', category: 'books', location: 'Academic Block A', dateTime: t(250) },
    { title: 'Black diary', description: 'Found a black hardbound diary with a year planner at the front.', category: 'books', location: 'Academic Block A', dateTime: t(253) }),

  pair(false, 'phones across distant zones, a week apart',
    { title: 'iPhone 12, white', description: 'White iPhone 12 with a cracked rear glass.', category: 'phones', location: 'Main Gate', dateTime: t(260) },
    { title: 'iPhone, white', description: 'Found a white iPhone, screen protector peeling, back is intact.', category: 'phones', location: 'Hostel Block C', dateTime: t(430) }),
];

