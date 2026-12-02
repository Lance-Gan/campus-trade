// The edit selects real actions by their capture markers. Durations are target seconds at normal speed.
export const scenes = {
  hero:     ['market', 'hero', 'Market', 'Browse photographs, prices and public pickup areas.'],
  radar:    ['market', 'radar', 'Community Radar', 'Move the map and search the visible pickup areas.'],
  moveout:  ['market', 'moveout', 'Move-out Market', 'Change the pickup deadline to narrow the available listings.'],
  studio:   ['market', 'studio', 'Listing Studio', 'Create a draft, crop the lamp photograph and save the listing details.'],
  bundle:   ['market', 'bundle', 'Bundle Builder', 'Edit an item disclosure within a single priced set.'],
  seller:   ['market', 'seller', 'Seller Centre', 'Open the seller’s completed-trade count and inspect the underlying record.'],
  ops:      ['market', 'ops', 'Operations Centre', 'Select a day and open the hourly activity behind it.'],
  mobile:   ['market', 'mobile', 'Mobile marketplace', 'Find an item and inspect it on a narrow screen.'],
  offer:    ['trade', 'deal-room-offer', 'Buyer · Deal Room', 'The buyer offers A$40 for the amber desk lamp.'],
  counter:  ['trade', 'deal-room-counteroffer', 'Seller · Deal Room', 'The seller counters at A$44 and suggests pickup at Carlton Library.'],
  reserve:  ['trade', 'deal-room-reservation', 'Buyer · Deal Room', 'The buyer accepts A$44 and the lamp is reserved.'],
  propose:  ['trade', 'trade-pickup-proposal', 'Pickup proposal', 'A participant proposes a time and public pickup area.'],
  confirm:  ['trade', 'trade-pickup-confirmation', 'Pickup confirmation', 'The buyer confirms the seller’s public pickup proposal.'],
  handoff:  ['trade', 'trade-handoff', 'Seller · Handoff', 'The seller records the handoff of the reserved item.'],
  receipt:  ['trade', 'trade-receipt', 'Buyer · Receipt', 'The buyer confirms receipt and completes the trade.'],
  review:   ['trade', 'trust-sealed-review', 'Verified review', 'A participant’s first review stays sealed while the other can still submit.'],
  trust:    ['trade', 'trust-reputation', 'Trust Engine', 'Compare the recorded outcomes with the adjusted estimate and its sample.'],
  want:     ['trade', 'smart-match', 'Want Board', 'Inspect the conditions that qualify a real listing for this request.'],
  casework: ['trade', 'trust-safety-casework', 'Trust and Safety', 'An assigned reviewer inspects evidence for a synthetic case.'],
}

// [scene, length, event label pattern, seconds shown before that event]. A null marker starts at the first usable frame.
export const tour = [
  ['hero', 5, null], ['radar', 6, 'Search applied', 2.8], ['want', 4.5, 'Match reasons', 1.8],
  ['studio', 8, 'New private draft created', 1.7], ['bundle', 4, 'Updated book disclosure saved', 1.8],
  ['offer', 4.5, 'appears in the room', 2.5], ['counter', 4.5, 'current offer becomes', 2.5],
  ['reserve', 4.5, 'Trade is reserved', 2.5], ['confirm', 4, 'confirmed public pickup', 2],
  ['handoff', 4.5, 'Handoff is reported', 2.5], ['receipt', 4.5, 'room moves to Completed', 2.5],
  ['review', 4.5, 'first review stays sealed', 2.5], ['trust', 6, 'Observed results show', 2.5], ['seller', 4.5, 'completed trade resolves', 2],
  ['ops', 6, 'hourly rows reconcile', 2.8],
]

export const features = {
  radar: [['radar']], studio: [['studio']], bundle: [['bundle']], moveout: [['moveout']],
  negotiation: [['offer', 6.5, 'appears in the room', 3.5], ['counter', 7, 'current offer becomes', 4], ['reserve', 6.5, 'Trade is reserved', 3.5]],
  pickup: [['propose', 5, 'proposal is stored', 3], ['confirm', 5, 'confirmed public pickup', 2.5], ['handoff', 5.5, 'Handoff is reported', 3], ['receipt', 5.5, 'room moves to Completed', 3]],
  reputation: [['review', 6, 'first review stays sealed', 2.5], ['trust', 10, 'Selecting the description', 4]], matching: [['want']], casework: [['casework']], seller: [['seller']], operations: [['ops']], mobile: [['mobile']],
}

export const gallery = {
  market:'hero', radar:'radar', moveout:'moveout', studio:'studio', bundle:'bundle', room:'counter',
  handoff:'receipt', trust:'trust', want:'want', casework:'casework', seller:'seller', ops:'ops', mobile:'mobile',
  review:'review', 'mobile-room':['receipt','trade-pickup-mobile.png'], appeal:['casework','trust-safety-appeal.png'],
}
