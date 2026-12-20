export interface StationFacility {
  id: string;
  name: string;
  zone: 'ENTRY' | 'SECURITY' | 'CONCOURSE' | 'PLATFORM';
  level: string;
  accessible: boolean;
}

export interface StationConfig {
  code: string;
  name: string;
  shortName: string;
  city: string;
  state: 'Maharashtra' | 'Gujarat';
  sequenceOrder: number; // 1 (Mumbai BKC) -> 12 (Sabarmati)
  kmFromMumbai: number;
  isUnderground: boolean;
  latitude: number;
  longitude: number;
  platformCount: number;
  defaultBoardingGatePrefix: string;
  tagline: string;
  parkingInfo: {
    levels: string;
    evChargingBays: number;
    accessibleSpaces: number;
    pickupZone: string;
  };
  taxiInfo: {
    bayLocation: string;
    appCabPickup: string;
    metroLink: string;
  };
  facilities: StationFacility[];
  accessibilityNotes: string;
}

/**
 * Official 12-station Mumbai-Ahmedabad High Speed Rail (MAHSR) corridor configuration
 * Ordered South -> North (Mumbai BKC to Sabarmati).
 * Station layout & distance figures are illustrative prototype data for MAHSR Connect.
 */
export const MAHSR_STATIONS: StationConfig[] = [
  {
    code: 'MUM',
    name: 'Mumbai (BKC)',
    shortName: 'Mumbai BKC',
    city: 'Mumbai',
    state: 'Maharashtra',
    sequenceOrder: 1,
    kmFromMumbai: 0.0,
    isUnderground: true,
    latitude: 19.0653,
    longitude: 72.8681,
    platformCount: 6,
    defaultBoardingGatePrefix: 'G-BKC',
    tagline: 'Underground Terminus • Bandra-Kurla Complex',
    parkingInfo: {
      levels: 'Basement B1 & B2 Multi-level Smart Park',
      evChargingBays: 48,
      accessibleSpaces: 24,
      pickupZone: 'East Plaza Drop-off Bay A',
    },
    taxiInfo: {
      bayLocation: 'Ground Level West Forecourt',
      appCabPickup: 'Dedicated App-Cab Zone P1–P4',
      metroLink: 'Direct pedestrian tunnel to Mumbai Metro Line 3 (BKC)',
    },
    facilities: [
      { id: 'f1', name: 'Baggage X-Ray & Smart Gates', zone: 'SECURITY', level: 'Concourse B1', accessible: true },
      { id: 'f2', name: 'Executive Lounge & Quiet Pods', zone: 'CONCOURSE', level: 'Concourse B1', accessible: true },
      { id: 'f3', name: 'High-Speed Elevators E1–E6', zone: 'CONCOURSE', level: 'B1 to B3', accessible: true },
      { id: 'f4', name: 'Tactile Path & Wheelchair Desk', zone: 'ENTRY', level: 'Ground / B1', accessible: true },
      { id: 'f5', name: 'Platform Screen Doors & Hydration', zone: 'PLATFORM', level: 'Platform B3', accessible: true },
    ],
    accessibilityNotes: 'Step-free lifts from Street Plaza to B1 Concourse and B3 Underground Platforms with tactile paving throughout.',
  },
  {
    code: 'THN',
    name: 'Thane',
    shortName: 'Thane',
    city: 'Thane',
    state: 'Maharashtra',
    sequenceOrder: 2,
    kmFromMumbai: 21.0,
    isUnderground: false,
    latitude: 19.1860,
    longitude: 73.0086,
    platformCount: 4,
    defaultBoardingGatePrefix: 'G-THN',
    tagline: 'Elevated Creekside Hub • Diva-Mumbra Corridor',
    parkingInfo: {
      levels: 'Ground & Podium Level East Wing',
      evChargingBays: 20,
      accessibleSpaces: 12,
      pickupZone: 'North Forecourt Express Bay',
    },
    taxiInfo: {
      bayLocation: 'West Concourse Exit Gate 2',
      appCabPickup: 'Smart Curb Lane B',
      metroLink: 'Feeder shuttle to Thane Central & Metro Line 4',
    },
    facilities: [
      { id: 'f1', name: 'Security Screening Hall', zone: 'SECURITY', level: 'Level 1', accessible: true },
      { id: 'f2', name: 'Traveler Cafe & Waiting Deck', zone: 'CONCOURSE', level: 'Level 1', accessible: true },
      { id: 'f3', name: 'Panoramic Lifts L1–L4', zone: 'CONCOURSE', level: 'L0 to L2', accessible: true },
      { id: 'f4', name: 'Platform Waiting Pods', zone: 'PLATFORM', level: 'Level 2', accessible: true },
    ],
    accessibilityNotes: 'Wide-aisle automated fare gates and dedicated ramps at North and South entrances.',
  },
  {
    code: 'VIR',
    name: 'Virar',
    shortName: 'Virar',
    city: 'Virar',
    state: 'Maharashtra',
    sequenceOrder: 3,
    kmFromMumbai: 66.0,
    isUnderground: false,
    latitude: 19.4559,
    longitude: 72.8114,
    platformCount: 4,
    defaultBoardingGatePrefix: 'G-VIR',
    tagline: 'North MMR Gateway • Elevated Viaduct Station',
    parkingInfo: {
      levels: 'Surface Park North & South Lots',
      evChargingBays: 16,
      accessibleSpaces: 10,
      pickupZone: 'Main Atrium Curb',
    },
    taxiInfo: {
      bayLocation: 'East Plaza Auto & Cab Stand',
      appCabPickup: 'Bay C1–C3',
      metroLink: 'Direct skywalk to Western Railway Virar Suburban',
    },
    facilities: [
      { id: 'f1', name: 'Automated Security Arch', zone: 'SECURITY', level: 'Concourse', accessible: true },
      { id: 'f2', name: 'Medical & First Aid Suite', zone: 'CONCOURSE', level: 'Concourse', accessible: true },
      { id: 'f3', name: 'High-Capacity Lifts L1–L3', zone: 'CONCOURSE', level: 'All Levels', accessible: true },
    ],
    accessibilityNotes: 'Audio-visual boarding beacons and step-free skywalk lifts.',
  },
  {
    code: 'BSR',
    name: 'Boisar',
    shortName: 'Boisar',
    city: 'Boisar',
    state: 'Maharashtra',
    sequenceOrder: 4,
    kmFromMumbai: 99.0,
    isUnderground: false,
    latitude: 19.8034,
    longitude: 72.7568,
    platformCount: 2,
    defaultBoardingGatePrefix: 'G-BSR',
    tagline: 'Palghar Coastal Industrial Corridor',
    parkingInfo: {
      levels: 'West Forecourt Open Park',
      evChargingBays: 12,
      accessibleSpaces: 8,
      pickupZone: 'Drop-off Lane A',
    },
    taxiInfo: {
      bayLocation: 'Station Main Porch',
      appCabPickup: 'Curb Zone T1',
      metroLink: 'Electric feeder buses to Tarapur & Palghar',
    },
    facilities: [
      { id: 'f1', name: 'Compact Security Zone', zone: 'SECURITY', level: 'Level 1', accessible: true },
      { id: 'f2', name: 'Digital Concierge & Lounge', zone: 'CONCOURSE', level: 'Level 1', accessible: true },
      { id: 'f3', name: 'Accessible Lifts E1–E2', zone: 'CONCOURSE', level: 'L0 to L2', accessible: true },
    ],
    accessibilityNotes: 'Dedicated wheelchair assistance kiosk right inside Entry Gate 1.',
  },
  {
    code: 'VAP',
    name: 'Vapi',
    shortName: 'Vapi',
    city: 'Vapi',
    state: 'Gujarat',
    sequenceOrder: 5,
    kmFromMumbai: 167.0,
    isUnderground: false,
    latitude: 20.3717,
    longitude: 72.9056,
    platformCount: 4,
    defaultBoardingGatePrefix: 'G-VAP',
    tagline: 'Southern Gujarat Gateway • Daman Link',
    parkingInfo: {
      levels: 'Covered Podium & Surface Lots',
      evChargingBays: 18,
      accessibleSpaces: 10,
      pickupZone: 'East Arrival Plaza',
    },
    taxiInfo: {
      bayLocation: 'South Exit Cab Rank',
      appCabPickup: 'Pickup Pier 2',
      metroLink: 'Intercity shuttle to Daman & Silvassa',
    },
    facilities: [
      { id: 'f1', name: 'Express Security Lanes', zone: 'SECURITY', level: 'Concourse', accessible: true },
      { id: 'f2', name: 'Business Work Pods', zone: 'CONCOURSE', level: 'Concourse', accessible: true },
      { id: 'f3', name: 'Dual Platform Lifts', zone: 'PLATFORM', level: 'Level 2', accessible: true },
    ],
    accessibilityNotes: 'Full braille signage and accessible restrooms across Concourse and Platforms.',
  },
  {
    code: 'BLM',
    name: 'Bilimora',
    shortName: 'Bilimora',
    city: 'Bilimora',
    state: 'Gujarat',
    sequenceOrder: 6,
    kmFromMumbai: 218.0,
    isUnderground: false,
    latitude: 20.7695,
    longitude: 72.9619,
    platformCount: 2,
    defaultBoardingGatePrefix: 'G-BLM',
    tagline: 'Navsari Orchard Hub • Mango-Inspired Canopy',
    parkingInfo: {
      levels: 'North Forecourt Green Park',
      evChargingBays: 12,
      accessibleSpaces: 8,
      pickupZone: 'Main Canopy Bay',
    },
    taxiInfo: {
      bayLocation: 'East Forecourt',
      appCabPickup: 'Bay A2',
      metroLink: 'Regional EV shuttle to Navsari & Saputara route',
    },
    facilities: [
      { id: 'f1', name: 'Security & Smart Gate', zone: 'SECURITY', level: 'Level 1', accessible: true },
      { id: 'f2', name: 'Concourse Refreshment Hub', zone: 'CONCOURSE', level: 'Level 1', accessible: true },
      { id: 'f3', name: 'Step-Free Elevators', zone: 'CONCOURSE', level: 'All Levels', accessible: true },
    ],
    accessibilityNotes: 'Zero-step transition from drop-off lane to elevator lobby.',
  },
  {
    code: 'SRT',
    name: 'Surat',
    shortName: 'Surat',
    city: 'Surat',
    state: 'Gujarat',
    sequenceOrder: 7,
    kmFromMumbai: 266.0,
    isUnderground: false,
    latitude: 21.1981,
    longitude: 72.8856,
    platformCount: 4,
    defaultBoardingGatePrefix: 'G-SRT',
    tagline: 'Diamond City Interchange • Antroli Smart Hub',
    parkingInfo: {
      levels: 'Multi-level Automated Park P1–P3',
      evChargingBays: 36,
      accessibleSpaces: 18,
      pickupZone: 'Diamond Plaza Drop-off',
    },
    taxiInfo: {
      bayLocation: 'Central Forecourt Cab Terminal',
      appCabPickup: 'Smart Bays S1–S6',
      metroLink: 'Integrated feeder to Surat Metro & BRTS',
    },
    facilities: [
      { id: 'f1', name: 'High-Throughput Security Hall', zone: 'SECURITY', level: 'Concourse', accessible: true },
      { id: 'f2', name: 'Diamond Business Lounge', zone: 'CONCOURSE', level: 'Concourse', accessible: true },
      { id: 'f3', name: 'Glass Elevators E1–E4', zone: 'CONCOURSE', level: 'All Levels', accessible: true },
      { id: 'f4', name: 'Climate-Controlled Platform Pods', zone: 'PLATFORM', level: 'Level 2', accessible: true },
    ],
    accessibilityNotes: 'Dedicated buggy cart service on request between Security and distant Coach Boarding Zones.',
  },
  {
    code: 'BRC',
    name: 'Bharuch',
    shortName: 'Bharuch',
    city: 'Bharuch',
    state: 'Gujarat',
    sequenceOrder: 8,
    kmFromMumbai: 326.0,
    isUnderground: false,
    latitude: 21.7051,
    longitude: 72.9959,
    platformCount: 4,
    defaultBoardingGatePrefix: 'G-BRC',
    tagline: 'Narmada Crossing Hub • Industrial Gateway',
    parkingInfo: {
      levels: 'West Plaza Covered Parking',
      evChargingBays: 14,
      accessibleSpaces: 10,
      pickupZone: 'North Gate Bay',
    },
    taxiInfo: {
      bayLocation: 'Ground Concourse East',
      appCabPickup: 'App-Cab Pier B',
      metroLink: 'EV shuttle link to Ankleshwar & Bharuch Junction',
    },
    facilities: [
      { id: 'f1', name: 'X-Ray & Gate Check', zone: 'SECURITY', level: 'Level 1', accessible: true },
      { id: 'f2', name: 'Passenger Waiting Hall', zone: 'CONCOURSE', level: 'Level 1', accessible: true },
      { id: 'f3', name: 'Platform Elevators L1–L2', zone: 'PLATFORM', level: 'Level 2', accessible: true },
    ],
    accessibilityNotes: 'Accessible tactile guides from Entry Gate through Platform Screen Doors.',
  },
  {
    code: 'VDD',
    name: 'Vadodara',
    shortName: 'Vadodara',
    city: 'Vadodara',
    state: 'Gujarat',
    sequenceOrder: 9,
    kmFromMumbai: 396.0,
    isUnderground: false,
    latitude: 22.3106,
    longitude: 73.1812,
    platformCount: 4,
    defaultBoardingGatePrefix: 'G-VDD',
    tagline: 'Central Gujarat Cultural & Rail Interchange',
    parkingInfo: {
      levels: 'Basement & Deck Parking East',
      evChargingBays: 28,
      accessibleSpaces: 14,
      pickupZone: 'Heritage Plaza Drop-off',
    },
    taxiInfo: {
      bayLocation: 'West Arrival Forecourt',
      appCabPickup: 'Smart Zone V1–V4',
      metroLink: 'Direct concourse walkway to Vadodara Junction',
    },
    facilities: [
      { id: 'f1', name: 'Multi-Lane Security Screening', zone: 'SECURITY', level: 'Concourse', accessible: true },
      { id: 'f2', name: 'Executive Transit Lounge', zone: 'CONCOURSE', level: 'Concourse', accessible: true },
      { id: 'f3', name: 'Central Lift Core L1–L4', zone: 'CONCOURSE', level: 'All Levels', accessible: true },
    ],
    accessibilityNotes: 'Full step-free rail-to-rail interchange corridor.',
  },
  {
    code: 'AND',
    name: 'Anand',
    shortName: 'Anand',
    city: 'Anand',
    state: 'Gujarat',
    sequenceOrder: 10,
    kmFromMumbai: 438.0,
    isUnderground: false,
    latitude: 22.5645,
    longitude: 72.9289,
    platformCount: 2,
    defaultBoardingGatePrefix: 'G-AND',
    tagline: 'Charotar Hub • Anand–Nadiad Corridor',
    parkingInfo: {
      levels: 'Surface Solar-Canopy Park',
      evChargingBays: 16,
      accessibleSpaces: 10,
      pickupZone: 'Main Entry Drop-off',
    },
    taxiInfo: {
      bayLocation: 'South Canopy Stand',
      appCabPickup: 'Bay A1',
      metroLink: 'Electric coach link to Anand & Nadiad',
    },
    facilities: [
      { id: 'f1', name: 'Security & Smart Gates', zone: 'SECURITY', level: 'Level 1', accessible: true },
      { id: 'f2', name: 'Concourse Cafe & Wi-Fi Zone', zone: 'CONCOURSE', level: 'Level 1', accessible: true },
      { id: 'f3', name: 'High-Speed Lifts E1–E2', zone: 'CONCOURSE', level: 'All Levels', accessible: true },
    ],
    accessibilityNotes: 'Priority boarding lounge and wheelchair escort available at Security Desk.',
  },
  {
    code: 'ADI',
    name: 'Ahmedabad',
    shortName: 'Ahmedabad',
    city: 'Ahmedabad',
    state: 'Gujarat',
    sequenceOrder: 11,
    kmFromMumbai: 499.0,
    isUnderground: false,
    latitude: 23.0268,
    longitude: 72.6008,
    platformCount: 4,
    defaultBoardingGatePrefix: 'G-ADI',
    tagline: 'Kalupur Integrated Multimodal Mega-Hub',
    parkingInfo: {
      levels: 'Multi-Modal Park Tower P1–P4',
      evChargingBays: 44,
      accessibleSpaces: 20,
      pickupZone: 'Kalupur Sky-Plaza Bay',
    },
    taxiInfo: {
      bayLocation: 'Integrated Ground Mobility Deck',
      appCabPickup: 'Smart Cab Zone A1–A6',
      metroLink: 'Direct skywalk to Ahmedabad Metro & Kalupur Railway',
    },
    facilities: [
      { id: 'f1', name: 'Automated Security & Biometric Gate', zone: 'SECURITY', level: 'Concourse', accessible: true },
      { id: 'f2', name: 'Heritage View Executive Lounge', zone: 'CONCOURSE', level: 'Concourse', accessible: true },
      { id: 'f3', name: 'Express Lifts L1–L6', zone: 'CONCOURSE', level: 'All Levels', accessible: true },
      { id: 'f4', name: 'Platform Climate Pods', zone: 'PLATFORM', level: 'Platform Deck', accessible: true },
    ],
    accessibilityNotes: 'Multimodal elevators connecting Metro, Indian Railways, BRTS and Bullet Train Platforms.',
  },
  {
    code: 'SBR',
    name: 'Sabarmati',
    shortName: 'Sabarmati',
    city: 'Ahmedabad',
    state: 'Gujarat',
    sequenceOrder: 12,
    kmFromMumbai: 508.2,
    isUnderground: false,
    latitude: 23.0772,
    longitude: 72.5838,
    platformCount: 6,
    defaultBoardingGatePrefix: 'G-SBR',
    tagline: 'Northern Terminus • Sabarmati Multimodal Transit Hub',
    parkingInfo: {
      levels: 'Hub Twin-Tower Parking P1–P5',
      evChargingBays: 52,
      accessibleSpaces: 24,
      pickupZone: 'Charkha Atrium Forecourt',
    },
    taxiInfo: {
      bayLocation: 'Transit Hub Ground Mobility Bay',
      appCabPickup: 'Zone S1–S8',
      metroLink: 'Direct concourse access to Ahmedabad Metro & Sabarmati Station',
    },
    facilities: [
      { id: 'f1', name: 'Terminus Security Plaza', zone: 'SECURITY', level: 'Concourse', accessible: true },
      { id: 'f2', name: 'Sabarmati Flagship Lounge', zone: 'CONCOURSE', level: 'Concourse', accessible: true },
      { id: 'f3', name: 'Accessible Elevators E1–E6', zone: 'CONCOURSE', level: 'All Levels', accessible: true },
      { id: 'f4', name: 'Terminus Platform Screen Doors', zone: 'PLATFORM', level: 'Platform Deck', accessible: true },
    ],
    accessibilityNotes: 'Full barrier-free multimodal terminus with sensory guidance and electric concourse buggies.',
  },
];

export const STATION_BY_CODE = new Map<string, StationConfig>(
  MAHSR_STATIONS.map((s) => [s.code, s])
);
