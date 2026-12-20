import { LanguageCode, Station, StationFacility } from '../types/models';

export interface LocalizedStationContent {
  parkingLevels: string;
  pickupZone: string;
  taxiBay: string;
  appCabPickup: string;
  metroLink: string;
  accessibilityNotes: string;
  facilities: Record<string, { name: string; level: string }>;
}

const FACILITY_ZONES: Record<LanguageCode, Record<StationFacility['zone'], string>> = {
  en: {
    ENTRY: 'ENTRY',
    SECURITY: 'SECURITY',
    CONCOURSE: 'CONCOURSE',
    PLATFORM: 'PLATFORM',
  },
  hi: {
    ENTRY: 'प्रवेश',
    SECURITY: 'सुरक्षा',
    CONCOURSE: 'कॉनकोर्स',
    PLATFORM: 'प्लेटफ़ॉर्म',
  },
  gu: {
    ENTRY: 'પ્રવેશ',
    SECURITY: 'સુરક્ષા',
    CONCOURSE: 'કોનકોર્સ',
    PLATFORM: 'પ્લેટફોર્મ',
  },
  mr: {
    ENTRY: 'प्रवेश',
    SECURITY: 'सुरक्षा',
    CONCOURSE: 'कॉन्कोर्स',
    PLATFORM: 'प्लॅटफॉर्म',
  },
};

const STATION_CONTENT: Record<LanguageCode, Record<string, LocalizedStationContent>> = {
  en: {
    MUM: {
      parkingLevels: 'Basement B1 & B2 Multi-level Smart Park',
      pickupZone: 'East Plaza Drop-off Bay A',
      taxiBay: 'Ground Level West Forecourt',
      appCabPickup: 'Dedicated App-Cab Zone P1–P4',
      metroLink: 'Direct pedestrian tunnel to Mumbai Metro Line 3 (BKC)',
      accessibilityNotes:
        'Step-free lifts from Street Plaza to B1 Concourse and B3 Underground Platforms with tactile paving throughout.',
      facilities: {
        f1: { name: 'Baggage X-Ray & Smart Gates', level: 'Concourse B1' },
        f2: { name: 'Executive Lounge & Quiet Pods', level: 'Concourse B1' },
        f3: { name: 'High-Speed Elevators E1–E6', level: 'B1 to B3' },
        f4: { name: 'Tactile Path & Wheelchair Desk', level: 'Ground / B1' },
        f5: { name: 'Platform Screen Doors & Hydration', level: 'Platform B3' },
      },
    },
    THN: {
      parkingLevels: 'Ground & Podium Level East Wing',
      pickupZone: 'North Forecourt Express Bay',
      taxiBay: 'West Concourse Exit Gate 2',
      appCabPickup: 'Smart Curb Lane B',
      metroLink: 'Feeder shuttle to Thane Central & Metro Line 4',
      accessibilityNotes:
        'Wide-aisle automated fare gates and dedicated ramps at North and South entrances.',
      facilities: {
        f1: { name: 'Security Screening Hall', level: 'Level 1' },
        f2: { name: 'Traveler Cafe & Waiting Deck', level: 'Level 1' },
        f3: { name: 'Panoramic Lifts L1–L4', level: 'L0 to L2' },
        f4: { name: 'Platform Waiting Pods', level: 'Level 2' },
      },
    },
    VIR: {
      parkingLevels: 'Surface Park North & South Lots',
      pickupZone: 'Main Atrium Curb',
      taxiBay: 'East Plaza Auto & Cab Stand',
      appCabPickup: 'Bay C1–C3',
      metroLink: 'Direct skywalk to Western Railway Virar Suburban',
      accessibilityNotes: 'Audio-visual boarding beacons and step-free skywalk lifts.',
      facilities: {
        f1: { name: 'Automated Security Arch', level: 'Concourse' },
        f2: { name: 'Medical & First Aid Suite', level: 'Concourse' },
        f3: { name: 'High-Capacity Lifts L1–L3', level: 'All Levels' },
      },
    },
    BSR: {
      parkingLevels: 'West Forecourt Open Park',
      pickupZone: 'Drop-off Lane A',
      taxiBay: 'Station Main Porch',
      appCabPickup: 'Curb Zone T1',
      metroLink: 'Electric feeder buses to Tarapur & Palghar',
      accessibilityNotes: 'Dedicated wheelchair assistance kiosk right inside Entry Gate 1.',
      facilities: {
        f1: { name: 'Compact Security Zone', level: 'Level 1' },
        f2: { name: 'Digital Concierge & Lounge', level: 'Level 1' },
        f3: { name: 'Accessible Lifts E1–E2', level: 'L0 to L2' },
      },
    },
    VAP: {
      parkingLevels: 'Covered Podium & Surface Lots',
      pickupZone: 'East Arrival Plaza',
      taxiBay: 'South Exit Cab Rank',
      appCabPickup: 'Pickup Pier 2',
      metroLink: 'Intercity shuttle to Daman & Silvassa',
      accessibilityNotes:
        'Full braille signage and accessible restrooms across Concourse and Platforms.',
      facilities: {
        f1: { name: 'Express Security Lanes', level: 'Concourse' },
        f2: { name: 'Business Work Pods', level: 'Concourse' },
        f3: { name: 'Dual Platform Lifts', level: 'Level 2' },
      },
    },
    BLM: {
      parkingLevels: 'North Forecourt Green Park',
      pickupZone: 'Main Canopy Bay',
      taxiBay: 'East Forecourt',
      appCabPickup: 'Bay A2',
      metroLink: 'Regional EV shuttle to Navsari & Saputara route',
      accessibilityNotes: 'Zero-step transition from drop-off lane to elevator lobby.',
      facilities: {
        f1: { name: 'Security & Smart Gate', level: 'Level 1' },
        f2: { name: 'Concourse Refreshment Hub', level: 'Level 1' },
        f3: { name: 'Step-Free Elevators', level: 'All Levels' },
      },
    },
    SRT: {
      parkingLevels: 'Multi-level Automated Park P1–P3',
      pickupZone: 'Diamond Plaza Drop-off',
      taxiBay: 'Central Forecourt Cab Terminal',
      appCabPickup: 'Smart Bays S1–S6',
      metroLink: 'Integrated feeder to Surat Metro & BRTS',
      accessibilityNotes:
        'Dedicated buggy cart service on request between Security and distant Coach Boarding Zones.',
      facilities: {
        f1: { name: 'High-Throughput Security Hall', level: 'Concourse' },
        f2: { name: 'Diamond Business Lounge', level: 'Concourse' },
        f3: { name: 'Glass Elevators E1–E4', level: 'All Levels' },
        f4: { name: 'Climate-Controlled Platform Pods', level: 'Level 2' },
      },
    },
    BRC: {
      parkingLevels: 'West Plaza Covered Parking',
      pickupZone: 'North Gate Bay',
      taxiBay: 'Ground Concourse East',
      appCabPickup: 'App-Cab Pier B',
      metroLink: 'EV shuttle link to Ankleshwar & Bharuch Junction',
      accessibilityNotes:
        'Accessible tactile guides from Entry Gate through Platform Screen Doors.',
      facilities: {
        f1: { name: 'X-Ray & Gate Check', level: 'Level 1' },
        f2: { name: 'Passenger Waiting Hall', level: 'Level 1' },
        f3: { name: 'Platform Elevators L1–L2', level: 'Level 2' },
      },
    },
    VDD: {
      parkingLevels: 'Basement & Deck Parking East',
      pickupZone: 'Heritage Plaza Drop-off',
      taxiBay: 'West Arrival Forecourt',
      appCabPickup: 'Smart Zone V1–V4',
      metroLink: 'Direct concourse walkway to Vadodara Junction',
      accessibilityNotes: 'Full step-free rail-to-rail interchange corridor.',
      facilities: {
        f1: { name: 'Multi-Lane Security Screening', level: 'Concourse' },
        f2: { name: 'Executive Transit Lounge', level: 'Concourse' },
        f3: { name: 'Central Lift Core L1–L4', level: 'All Levels' },
      },
    },
    AND: {
      parkingLevels: 'Surface Solar-Canopy Park',
      pickupZone: 'Main Entry Drop-off',
      taxiBay: 'South Canopy Stand',
      appCabPickup: 'Bay A1',
      metroLink: 'Electric coach link to Anand & Nadiad',
      accessibilityNotes:
        'Priority boarding lounge and wheelchair escort available at Security Desk.',
      facilities: {
        f1: { name: 'Security & Smart Gates', level: 'Level 1' },
        f2: { name: 'Concourse Cafe & Wi-Fi Zone', level: 'Level 1' },
        f3: { name: 'High-Speed Lifts E1–E2', level: 'All Levels' },
      },
    },
    ADI: {
      parkingLevels: 'Multi-Modal Park Tower P1–P4',
      pickupZone: 'Kalupur Sky-Plaza Bay',
      taxiBay: 'Integrated Ground Mobility Deck',
      appCabPickup: 'Smart Cab Zone A1–A6',
      metroLink: 'Direct skywalk to Ahmedabad Metro & Kalupur Railway',
      accessibilityNotes:
        'Multimodal elevators connecting Metro, Indian Railways, BRTS and Bullet Train Platforms.',
      facilities: {
        f1: { name: 'Automated Security & Biometric Gate', level: 'Concourse' },
        f2: { name: 'Heritage View Executive Lounge', level: 'Concourse' },
        f3: { name: 'Express Lifts L1–L6', level: 'All Levels' },
        f4: { name: 'Platform Climate Pods', level: 'Platform Deck' },
      },
    },
    SBR: {
      parkingLevels: 'Hub Twin-Tower Parking P1–P5',
      pickupZone: 'Charkha Atrium Forecourt',
      taxiBay: 'Transit Hub Ground Mobility Bay',
      appCabPickup: 'Zone S1–S8',
      metroLink: 'Direct concourse access to Ahmedabad Metro & Sabarmati Station',
      accessibilityNotes:
        'Full barrier-free multimodal terminus with sensory guidance and electric concourse buggies.',
      facilities: {
        f1: { name: 'Terminus Security Plaza', level: 'Concourse' },
        f2: { name: 'Sabarmati Flagship Lounge', level: 'Concourse' },
        f3: { name: 'Accessible Elevators E1–E6', level: 'All Levels' },
        f4: { name: 'Terminus Platform Screen Doors', level: 'Platform Deck' },
      },
    },
  },
  hi: {
    MUM: {
      parkingLevels: 'बेसमेंट B1 और B2 मल्टी-लेवल स्मार्ट पार्क',
      pickupZone: 'ईस्ट प्लाज़ा ड्रॉप-ऑफ बे A',
      taxiBay: 'भूतल वेस्ट फोरकोर्ट',
      appCabPickup: 'समर्पित ऐप-कैब ज़ोन P1–P4',
      metroLink: 'मुंबई मेट्रो लाइन 3 (BKC) से सीधा पैदल सुरंग संपर्क',
      accessibilityNotes:
        'स्ट्रीट प्लाज़ा से B1 कॉनकोर्स और B3 भूमिगत प्लेटफ़ॉर्म तक संपूर्ण स्पर्श टाइल और स्टेप-फ़्री लिफ़्ट।',
      facilities: {
        f1: { name: 'बैगेज एक्स-रे और स्मार्ट गेट', level: 'कॉनकोर्स B1' },
        f2: { name: 'एग्जीक्यूटिव लाउंज और क्वाइट पॉड्स', level: 'कॉनकोर्स B1' },
        f3: { name: 'हाई-स्पीड एलिवेटर E1–E6', level: 'B1 से B3' },
        f4: { name: 'टैक्टाइल पथ और व्हीलचेयर डेस्क', level: 'भूतल / B1' },
        f5: { name: 'प्लेटफ़ॉर्म स्क्रीन डोर और पेयजल', level: 'प्लेटफ़ॉर्म B3' },
      },
    },
    THN: {
      parkingLevels: 'भूतल और पोडियम स्तर ईस्ट विंग',
      pickupZone: 'नॉर्थ फोरकोर्ट एक्सप्रेस बे',
      taxiBay: 'वेस्ट कॉनकोर्स निकास गेट 2',
      appCabPickup: 'स्मार्ट कर्ब लेन B',
      metroLink: 'ठाणे सेंट्रल और मेट्रो लाइन 4 के लिए फीडर शटल',
      accessibilityNotes: 'उत्तर और दक्षिण प्रवेश द्वारों पर चौड़े स्वचालित किराया गेट और रैंप।',
      facilities: {
        f1: { name: 'सुरक्षा जांच हॉल', level: 'स्तर 1' },
        f2: { name: 'यात्री कैफ़े और प्रतीक्षा डेक', level: 'स्तर 1' },
        f3: { name: 'पैनोरमिक लिफ़्ट L1–L4', level: 'L0 से L2' },
        f4: { name: 'प्लेटफ़ॉर्म प्रतीक्षा पॉड्स', level: 'स्तर 2' },
      },
    },
    VIR: {
      parkingLevels: 'उत्तर और दक्षिण सतह पार्किंग स्थल',
      pickupZone: 'मुख्य एट्रियम कर्ब',
      taxiBay: 'ईस्ट प्लाज़ा ऑटो और कैब स्टैंड',
      appCabPickup: 'बे C1–C3',
      metroLink: 'पश्चिम रेलवे विरार उपनगरीय स्टेशन से सीधा स्काईवॉक',
      accessibilityNotes: 'ऑडियो-विजुअल बोर्डिंग बीकन और स्टेप-फ़्री स्काईवॉक लिफ़्ट।',
      facilities: {
        f1: { name: 'स्वचालित सुरक्षा आर्च', level: 'कॉनकोर्स' },
        f2: { name: 'चिकित्सा एवं प्राथमिक उपचार कक्ष', level: 'कॉनकोर्स' },
        f3: { name: 'उच्च-क्षमता लिफ़्ट L1–L3', level: 'सभी स्तर' },
      },
    },
    BSR: {
      parkingLevels: 'वेस्ट फोरकोर्ट ओपन पार्क',
      pickupZone: 'ड्रॉप-ऑफ लेन A',
      taxiBay: 'स्टेशन मुख्य पोर्च',
      appCabPickup: 'कर्ब ज़ोन T1',
      metroLink: 'तारापुर और पालघर के लिए इलेक्ट्रिक फीडर बसें',
      accessibilityNotes: 'प्रवेश गेट 1 के ठीक अंदर समर्पित व्हीलचेयर सहायता कियोस्क।',
      facilities: {
        f1: { name: 'कॉम्पैक्ट सुरक्षा क्षेत्र', level: 'स्तर 1' },
        f2: { name: 'डिजिटल कॉन्सियर्ज और लाउंज', level: 'स्तर 1' },
        f3: { name: 'सुगम्य लिफ़्ट E1–E2', level: 'L0 से L2' },
      },
    },
    VAP: {
      parkingLevels: 'कवर्ड पोडियम और सतह पार्किंग',
      pickupZone: 'ईस्ट अराइवल प्लाज़ा',
      taxiBay: 'साउथ एग्जिट कैब रैंक',
      appCabPickup: 'पिकअप पियर 2',
      metroLink: 'दमन और सिलवासा के लिए इंटरसिटी शटल',
      accessibilityNotes: 'कॉनकोर्स और प्लेटफ़ॉर्म पर पूर्ण ब्रेल संकेतक और सुगम्य शौचालय।',
      facilities: {
        f1: { name: 'एक्सप्रेस सुरक्षा लेन', level: 'कॉनकोर्स' },
        f2: { name: 'बिज़नेस वर्क पॉड्स', level: 'कॉनकोर्स' },
        f3: { name: 'डुअल प्लेटफ़ॉर्म लिफ़्ट', level: 'स्तर 2' },
      },
    },
    BLM: {
      parkingLevels: 'नॉर्थ फोरकोर्ट ग्रीन पार्क',
      pickupZone: 'मेन कैनोपी बे',
      taxiBay: 'ईस्ट फोरकोर्ट',
      appCabPickup: 'बे A2',
      metroLink: 'नवसारी और सापुतारा मार्ग के लिए क्षेत्रीय EV शटल',
      accessibilityNotes: 'ड्रॉप-ऑफ लेन से एलिवेटर लॉबी तक बिना सीढ़ी का मार्ग।',
      facilities: {
        f1: { name: 'सुरक्षा और स्मार्ट गेट', level: 'स्तर 1' },
        f2: { name: 'कॉनकोर्स जलपान केंद्र', level: 'स्तर 1' },
        f3: { name: 'स्टेप-फ़्री एलिवेटर', level: 'सभी स्तर' },
      },
    },
    SRT: {
      parkingLevels: 'मल्टी-लेवल स्वचालित पार्क P1–P3',
      pickupZone: 'डायमंड प्लाज़ा ड्रॉप-ऑफ',
      taxiBay: 'सेंट्रल फोरकोर्ट कैब टर्मिनल',
      appCabPickup: 'स्मार्ट बे S1–S6',
      metroLink: 'सूरत मेट्रो और BRTS से एकीकृत फीडर संपर्क',
      accessibilityNotes: 'सुरक्षा से दूरस्थ कोच ज़ोन तक अनुरोध पर समर्पित बग्गी कार्ट सेवा।',
      facilities: {
        f1: { name: 'हाई-थ्रूपुट सुरक्षा हॉल', level: 'कॉनकोर्स' },
        f2: { name: 'डायमंड बिज़नेस लाउंज', level: 'कॉनकोर्स' },
        f3: { name: 'ग्लास एलिवेटर E1–E4', level: 'सभी स्तर' },
        f4: { name: 'वातानुकूलित प्लेटफ़ॉर्म पॉड्स', level: 'स्तर 2' },
      },
    },
    BRC: {
      parkingLevels: 'वेस्ट प्लाज़ा कवर्ड पार्किंग',
      pickupZone: 'नॉर्थ गेट बे',
      taxiBay: 'ग्राउंड कॉनकोर्स ईस्ट',
      appCabPickup: 'ऐप-कैब पियर B',
      metroLink: 'अंकलेश्वर और भरूच जंक्शन के लिए EV शटल लिंक',
      accessibilityNotes: 'प्रवेश गेट से प्लेटफ़ॉर्म स्क्रीन डोर तक सुगम्य स्पर्श मार्गदर्शक।',
      facilities: {
        f1: { name: 'एक्स-रे और गेट जांच', level: 'स्तर 1' },
        f2: { name: 'यात्री प्रतीक्षालय', level: 'स्तर 1' },
        f3: { name: 'प्लेटफ़ॉर्म एलिवेटर L1–L2', level: 'स्तर 2' },
      },
    },
    VDD: {
      parkingLevels: 'बेसमेंट और डेक पार्किंग ईस्ट',
      pickupZone: 'हेरिटेज प्लाज़ा ड्रॉप-ऑफ',
      taxiBay: 'वेस्ट अराइवल फोरकोर्ट',
      appCabPickup: 'स्मार्ट ज़ोन V1–V4',
      metroLink: 'वडोदरा जंक्शन तक सीधा कॉनकोर्स वॉकवे',
      accessibilityNotes: 'पूर्ण स्टेप-फ़्री रेल-टू-रेल इंटरचेंज कॉरिडोर।',
      facilities: {
        f1: { name: 'मल्टी-लेन सुरक्षा जांच', level: 'कॉनकोर्स' },
        f2: { name: 'एग्जीक्यूटिव ट्रांज़िट लाउंज', level: 'कॉनकोर्स' },
        f3: { name: 'सेंट्रल लिफ़्ट कोर L1–L4', level: 'सभी स्तर' },
      },
    },
    AND: {
      parkingLevels: 'सोलर-कैनोपी सतह पार्किंग',
      pickupZone: 'मुख्य प्रवेश ड्रॉप-ऑफ',
      taxiBay: 'साउथ कैनोपी स्टैंड',
      appCabPickup: 'बे A1',
      metroLink: 'आणंद और नडियाद के लिए इलेक्ट्रिक कोच लिंक',
      accessibilityNotes: 'सुरक्षा डेस्क पर प्राथमिकता बोर्डिंग लाउंज और व्हीलचेयर एस्कॉर्ट उपलब्ध।',
      facilities: {
        f1: { name: 'सुरक्षा और स्मार्ट गेट', level: 'स्तर 1' },
        f2: { name: 'कॉनकोर्स कैफ़े और वाई-फ़ाई ज़ोन', level: 'स्तर 1' },
        f3: { name: 'हाई-स्पीड लिफ़्ट E1–E2', level: 'सभी स्तर' },
      },
    },
    ADI: {
      parkingLevels: 'मल्टी-मॉडल पार्क टावर P1–P4',
      pickupZone: 'कालूपुर स्काई-प्लाज़ा बे',
      taxiBay: 'एकीकृत ग्राउंड मोबिलिटी डेक',
      appCabPickup: 'स्मार्ट कैब ज़ोन A1–A6',
      metroLink: 'अहमदाबाद मेट्रो और कालूपुर रेलवे से सीधा स्काईवॉक',
      accessibilityNotes:
        'मेट्रो, भारतीय रेल, BRTS और बुलेट ट्रेन प्लेटफ़ॉर्म को जोड़ने वाले मल्टीमॉडल एलिवेटर।',
      facilities: {
        f1: { name: 'स्वचालित सुरक्षा और बायोमेट्रिक गेट', level: 'कॉनकोर्स' },
        f2: { name: 'हेरिटेज व्यू एग्जीक्यूटिव लाउंज', level: 'कॉनकोर्स' },
        f3: { name: 'एक्सप्रेस लिफ़्ट L1–L6', level: 'सभी स्तर' },
        f4: { name: 'प्लेटफ़ॉर्म क्लाइमेट पॉड्स', level: 'प्लेटफ़ॉर्म डेक' },
      },
    },
    SBR: {
      parkingLevels: 'हब ट्विन-टावर पार्किंग P1–P5',
      pickupZone: 'चरखा एट्रियम फोरकोर्ट',
      taxiBay: 'ट्रांज़िट हब ग्राउंड मोबिलिटी बे',
      appCabPickup: 'ज़ोन S1–S8',
      metroLink: 'अहमदाबाद मेट्रो और साबरमती स्टेशन तक सीधा कॉनकोर्स प्रवेश',
      accessibilityNotes:
        'संवेदी मार्गदर्शन और इलेक्ट्रिक कॉनकोर्स बग्गी के साथ पूर्णतः बाधारहित मल्टीमॉडल टर्मिनस।',
      facilities: {
        f1: { name: 'टर्मिनस सुरक्षा प्लाज़ा', level: 'कॉनकोर्स' },
        f2: { name: 'साबरमती फ़्लैगशिप लाउंज', level: 'कॉनकोर्स' },
        f3: { name: 'सुगम्य एलिवेटर E1–E6', level: 'सभी स्तर' },
        f4: { name: 'टर्मिनस प्लेटफ़ॉर्म स्क्रीन डोर', level: 'प्लेटफ़ॉर्म डेक' },
      },
    },
  },
  gu: {
    MUM: {
      parkingLevels: 'બેઝમેન્ટ B1 અને B2 મલ્ટી-લેવલ સ્માર્ટ પાર્ક',
      pickupZone: 'ઈસ્ટ પ્લાઝા ડ્રોપ-ઓફ બે A',
      taxiBay: 'ગ્રાઉન્ડ લેવલ વેસ્ટ ફોરકોર્ટ',
      appCabPickup: 'સમર્પિત એપ-કેબ ઝોન P1–P4',
      metroLink: 'મુંબઈ મેટ્રો લાઇન 3 (BKC) સાથે સીધી પગપાળા ટનલ',
      accessibilityNotes:
        'સ્ટ્રીટ પ્લાઝાથી B1 કોનકોર્સ અને B3 ભૂગર્ભ પ્લેટફોર્મ સુધી સ્ટેપ-ફ્રી લિફ્ટ અને ટેક્ટાઇલ ટાઇલ્સ.',
      facilities: {
        f1: { name: 'બેગેજ એક્સ-રે અને સ્માર્ટ ગેટ', level: 'કોનકોર્સ B1' },
        f2: { name: 'એક્ઝિક્યુટિવ લાઉન્જ અને ક્વાઇટ પોડ્સ', level: 'કોનકોર્સ B1' },
        f3: { name: 'હાઈ-સ્પીડ એલિવેટર્સ E1–E6', level: 'B1 થી B3' },
        f4: { name: 'ટેક્ટાઇલ પથ અને વ્હીલચેર ડેસ્ક', level: 'ગ્રાઉન્ડ / B1' },
        f5: { name: 'પ્લેટફોર્મ સ્ક્રીન ડોર અને પીવાનું પાણી', level: 'પ્લેટફોર્મ B3' },
      },
    },
    THN: {
      parkingLevels: 'ગ્રાઉન્ડ અને પોડિયમ લેવલ ઈસ્ટ વિંગ',
      pickupZone: 'નોર્થ ફોરકોર્ટ એક્સપ્રેસ બે',
      taxiBay: 'વેસ્ટ કોનકોર્સ એક્ઝિટ ગેટ 2',
      appCabPickup: 'સ્માર્ટ કર્બ લેન B',
      metroLink: 'ઠાણે સેન્ટ્રલ અને મેટ્રો લાઇન 4 માટે ફીડર શટલ',
      accessibilityNotes: 'ઉત્તર અને દક્ષિણ પ્રવેશદ્વારો પર પહોળા ઓટોમેટેડ ફેર ગેટ અને રેમ્પ.',
      facilities: {
        f1: { name: 'સુરક્ષા તપાસ હોલ', level: 'સ્તર 1' },
        f2: { name: 'મુસાફર કાફે અને વેઇટિંગ ડેક', level: 'સ્તર 1' },
        f3: { name: 'પેનોરામિક લિફ્ટ L1–L4', level: 'L0 થી L2' },
        f4: { name: 'પ્લેટફોર્મ વેઇટિંગ પોડ્સ', level: 'સ્તર 2' },
      },
    },
    VIR: {
      parkingLevels: 'ઉત્તર અને દક્ષિણ સરફેસ પાર્કિંગ લોટ',
      pickupZone: 'મુખ્ય એટ્રિયમ કર્બ',
      taxiBay: 'ઈસ્ટ પ્લાઝા ઓટો અને કેબ સ્ટેન્ડ',
      appCabPickup: 'બે C1–C3',
      metroLink: 'પશ્ચિમ રેલવે વિરાર ઉપનગરીય સ્ટેશન સાથે સીધો સ્કાયવોક',
      accessibilityNotes: 'ઓડિયો-વિઝ્યુઅલ બોર્ડિંગ બીકન અને સ્ટેપ-ફ્રી સ્કાયવોક લિફ્ટ.',
      facilities: {
        f1: { name: 'ઓટોમેટેડ સુરક્ષા આર્ચ', level: 'કોનકોર્સ' },
        f2: { name: 'તબીબી અને પ્રાથમિક સારવાર કક્ષ', level: 'કોનકોર્સ' },
        f3: { name: 'ઉચ્ચ-ક્ષમતા લિફ્ટ L1–L3', level: 'બધા સ્તર' },
      },
    },
    BSR: {
      parkingLevels: 'વેસ્ટ ફોરકોર્ટ ઓપન પાર્ક',
      pickupZone: 'ડ્રોપ-ઓફ લેન A',
      taxiBay: 'સ્ટેશન મેઇન પોર્ચ',
      appCabPickup: 'કર્બ ઝોન T1',
      metroLink: 'તારાપુર અને પાલઘર માટે ઇલેક્ટ્રિક ફીડર બસો',
      accessibilityNotes: 'પ્રવેશ ગેટ 1 ની અંદર સમર્પિત વ્હીલચેર સહાય કિઓસ્ક.',
      facilities: {
        f1: { name: 'કોમ્પેક્ટ સુરક્ષા ઝોન', level: 'સ્તર 1' },
        f2: { name: 'ડિજિટલ કોન્સિઅર્જ અને લાઉન્જ', level: 'સ્તર 1' },
        f3: { name: 'સુલભ લિફ્ટ E1–E2', level: 'L0 થી L2' },
      },
    },
    VAP: {
      parkingLevels: 'કવર્ડ પોડિયમ અને સરફેસ લોટ',
      pickupZone: 'ઈસ્ટ અરાઇવલ પ્લાઝા',
      taxiBay: 'સાઉથ એક્ઝિટ કેબ રેન્ક',
      appCabPickup: 'પિકઅપ પિયર 2',
      metroLink: 'દમણ અને સિલવાસા માટે ઇન્ટરસિટી શટલ',
      accessibilityNotes: 'કોનકોર્સ અને પ્લેટફોર્મ પર સંપૂર્ણ બ્રેઇલ સાઇનેજ અને સુલભ શૌચાલય.',
      facilities: {
        f1: { name: 'એક્સપ્રેસ સુરક્ષા લેન', level: 'કોનકોર્સ' },
        f2: { name: 'બિઝનેસ વર્ક પોડ્સ', level: 'કોનકોર્સ' },
        f3: { name: 'ડ્યુઅલ પ્લેટફોર્મ લિફ્ટ', level: 'સ્તર 2' },
      },
    },
    BLM: {
      parkingLevels: 'નોર્થ ફોરકોર્ટ ગ્રીન પાર્ક',
      pickupZone: 'મેઇન કેનોપી બે',
      taxiBay: 'ઈસ્ટ ફોરકોર્ટ',
      appCabPickup: 'બે A2',
      metroLink: 'નવસારી અને સાપુતારા રૂટ માટે પ્રાદેશિક EV શટલ',
      accessibilityNotes: 'ડ્રોપ-ઓફ લેનથી એલિવેટર લોબી સુધી શૂન્ય-પગથિયાંનો પ્રવેશ.',
      facilities: {
        f1: { name: 'સુરક્ષા અને સ્માર્ટ ગેટ', level: 'સ્તર 1' },
        f2: { name: 'કોનકોર્સ રિફ્રેશમેન્ટ હબ', level: 'સ્તર 1' },
        f3: { name: 'સ્ટેપ-ફ્રી એલિવેટર્સ', level: 'બધા સ્તર' },
      },
    },
    SRT: {
      parkingLevels: 'મલ્ટી-લેવલ ઓટોમેટેડ પાર્ક P1–P3',
      pickupZone: 'ડાયમંડ પ્લાઝા ડ્રોપ-ઓફ',
      taxiBay: 'સેન્ટ્રલ ફોરકોર્ટ કેબ ટર્મિનલ',
      appCabPickup: 'સ્માર્ટ બે S1–S6',
      metroLink: 'સુરત મેટ્રો અને BRTS સાથે સંકલિત ફીડર',
      accessibilityNotes: 'સુરક્ષાથી દૂરના કોચ બોર્ડિંગ ઝોન સુધી વિનંતી પર બગી કાર્ટ સેવા.',
      facilities: {
        f1: { name: 'હાઈ-થ્રુપુટ સુરક્ષા હોલ', level: 'કોનકોર્સ' },
        f2: { name: 'ડાયમંડ બિઝનેસ લાઉન્જ', level: 'કોનકોર્સ' },
        f3: { name: 'ગ્લાસ એલિવેટર્સ E1–E4', level: 'બધા સ્તર' },
        f4: { name: 'વાતાનુકૂલિત પ્લેટફોર્મ પોડ્સ', level: 'સ્તર 2' },
      },
    },
    BRC: {
      parkingLevels: 'વેસ્ટ પ્લાઝા કવર્ડ પાર્કિંગ',
      pickupZone: 'નોર્થ ગેટ બે',
      taxiBay: 'ગ્રાઉન્ડ કોનકોર્સ ઈસ્ટ',
      appCabPickup: 'એપ-કેબ પિયર B',
      metroLink: 'અંકલેશ્વર અને ભરૂચ જંક્શન માટે EV શટલ લિંક',
      accessibilityNotes: 'પ્રવેશ ગેટથી પ્લેટફોર્મ સ્ક્રીન ડોર સુધી સુલભ ટેક્ટાઇલ માર્ગદર્શિકા.',
      facilities: {
        f1: { name: 'એક્સ-રે અને ગેટ તપાસ', level: 'સ્તર 1' },
        f2: { name: 'મુસાફર વેઇટિંગ હોલ', level: 'સ્તર 1' },
        f3: { name: 'પ્લેટફોર્મ એલિવેટર્સ L1–L2', level: 'સ્તર 2' },
      },
    },
    VDD: {
      parkingLevels: 'બેઝમેન્ટ અને ડેક પાર્કિંગ ઈસ્ટ',
      pickupZone: 'હેરિટેજ પ્લાઝા ડ્રોપ-ઓફ',
      taxiBay: 'વેસ્ટ અરાઇવલ ફોરકોર્ટ',
      appCabPickup: 'સ્માર્ટ ઝોન V1–V4',
      metroLink: 'વડોદરા જંક્શન સુધી સીધો કોનકોર્સ વોકવે',
      accessibilityNotes: 'સંપૂર્ણ સ્ટેપ-ફ્રી રેલ-ટુ-રેલ ઇન્ટરચેન્જ કોરિડોર.',
      facilities: {
        f1: { name: 'મલ્ટી-લેન સુરક્ષા તપાસ', level: 'કોનકોર્સ' },
        f2: { name: 'એક્ઝિક્યુટિવ ટ્રાન્ઝિટ લાઉન્જ', level: 'કોનકોર્સ' },
        f3: { name: 'સેન્ટ્રલ લિફ્ટ કોર L1–L4', level: 'બધા સ્તર' },
      },
    },
    AND: {
      parkingLevels: 'સરફેસ સોલર-કેનોપી પાર્ક',
      pickupZone: 'મેઇન એન્ટ્રી ડ્રોપ-ઓફ',
      taxiBay: 'સાઉથ કેનોપી સ્ટેન્ડ',
      appCabPickup: 'બે A1',
      metroLink: 'આણંદ અને નડિયાદ માટે ઇલેક્ટ્રિક કોચ લિંક',
      accessibilityNotes: 'સુરક્ષા ડેસ્ક પર પ્રાથમિક બોર્ડિંગ લાઉન્જ અને વ્હીલચેર એસ્કોર્ટ ઉપલબ્ધ.',
      facilities: {
        f1: { name: 'સુરક્ષા અને સ્માર્ટ ગેટ', level: 'સ્તર 1' },
        f2: { name: 'કોનકોર્સ કાફે અને Wi-Fi ઝોન', level: 'સ્તર 1' },
        f3: { name: 'હાઈ-સ્પીડ લિફ્ટ E1–E2', level: 'બધા સ્તર' },
      },
    },
    ADI: {
      parkingLevels: 'મલ્ટી-મોડલ પાર્ક ટાવર P1–P4',
      pickupZone: 'કાલુપુર સ્કાય-પ્લાઝા બે',
      taxiBay: 'સંકલિત ગ્રાઉન્ડ મોબિલિટી ડેક',
      appCabPickup: 'સ્માર્ટ કેબ ઝોન A1–A6',
      metroLink: 'અમદાવાદ મેટ્રો અને કાલુપુર રેલવે સાથે સીધો સ્કાયવોક',
      accessibilityNotes:
        'મેટ્રો, ભારતીય રેલવે, BRTS અને બુલેટ ટ્રેન પ્લેટફોર્મને જોડતી મલ્ટીમોડલ લિફ્ટ.',
      facilities: {
        f1: { name: 'ઓટોમેટેડ સુરક્ષા અને બાયોમેટ્રિક ગેટ', level: 'કોનકોર્સ' },
        f2: { name: 'હેરિટેજ વ્યૂ એક્ઝિક્યુટિવ લાઉન્જ', level: 'કોનકોર્સ' },
        f3: { name: 'એક્સપ્રેસ લિફ્ટ L1–L6', level: 'બધા સ્તર' },
        f4: { name: 'પ્લેટફોર્મ ક્લાઇમેટ પોડ્સ', level: 'પ્લેટફોર્મ ડેક' },
      },
    },
    SBR: {
      parkingLevels: 'હબ ટ્વિન-ટાવર પાર્કિંગ P1–P5',
      pickupZone: 'ચરખા એટ્રિયમ ફોરકોર્ટ',
      taxiBay: 'ટ્રાન્ઝિટ હબ ગ્રાઉન્ડ મોબિલિટી બે',
      appCabPickup: 'ઝોન S1–S8',
      metroLink: 'અમદાવાદ મેટ્રો અને સાબરમતી સ્ટેશન સુધી સીધો કોનકોર્સ પ્રવેશ',
      accessibilityNotes:
        'સંવેદી માર્ગદર્શન અને ઇલેક્ટ્રિક કોનકોર્સ બગી સાથે સંપૂર્ણ અવરોધ-મુક્ત મલ્ટીમોડલ ટર્મિનસ.',
      facilities: {
        f1: { name: 'ટર્મિનસ સુરક્ષા પ્લાઝા', level: 'કોનકોર્સ' },
        f2: { name: 'સાબરમતી ફ્લેગશિપ લાઉન્જ', level: 'કોનકોર્સ' },
        f3: { name: 'સુલભ એલિવેટર્સ E1–E6', level: 'બધા સ્તર' },
        f4: { name: 'ટર્મિનસ પ્લેટફોર્મ સ્ક્રીન ડોર', level: 'પ્લેટફોર્મ ડેક' },
      },
    },
  },
  mr: {
    MUM: {
      parkingLevels: 'तळघर B1 आणि B2 मल्टी-लेव्हल स्मार्ट पार्क',
      pickupZone: 'ईस्ट प्लाझा ड्रॉप-ऑफ बे A',
      taxiBay: 'तळमजला वेस्ट फोरकोर्ट',
      appCabPickup: 'समर्पित अ‍ॅप-कॅब झोन P1–P4',
      metroLink: 'मुंबई मेट्रो लाइन 3 (BKC) शी थेट पादचारी भुयारी मार्ग',
      accessibilityNotes:
        'रस्त्यावरील प्लाझापासून B1 कॉन्कोर्स आणि B3 भूमिगत प्लॅटफॉर्मपर्यंत संपूर्ण स्पर्श फरश्या व स्टेप-फ्री लिफ्ट.',
      facilities: {
        f1: { name: 'सामान एक्स-रे आणि स्मार्ट गेट्स', level: 'कॉन्कोर्स B1' },
        f2: { name: 'एक्झिक्युटिव्ह लाउंज आणि क्वाएट पॉड्स', level: 'कॉन्कोर्स B1' },
        f3: { name: 'हाय-स्पीड लिफ्ट E1–E6', level: 'B1 ते B3' },
        f4: { name: 'स्पर्श मार्ग आणि व्हीलचेअर कक्ष', level: 'तळमजला / B1' },
        f5: { name: 'प्लॅटफॉर्म स्क्रीन डोअर्स आणि पेयजल', level: 'प्लॅटफॉर्म B3' },
      },
    },
    THN: {
      parkingLevels: 'तळमजला आणि पोडियम स्तर ईस्ट विंग',
      pickupZone: 'नॉर्थ फोरकोर्ट एक्सप्रेस बे',
      taxiBay: 'वेस्ट कॉन्कोर्स बाहेर पडण्याचा गेट 2',
      appCabPickup: 'स्मार्ट कर्ब लेन B',
      metroLink: 'ठाणे सेंट्रल आणि मेट्रो लाइन 4 साठी फीडर शटल',
      accessibilityNotes: 'उत्तर आणि दक्षिण प्रवेशद्वारांवर रुंद स्वयंचलित तिकीट गेट्स व रॅम्प.',
      facilities: {
        f1: { name: 'सुरक्षा तपासणी हॉल', level: 'स्तर 1' },
        f2: { name: 'प्रवासी कॅफे आणि प्रतीक्षा डेक', level: 'स्तर 1' },
        f3: { name: 'पॅनोरॅमिक लिफ्ट L1–L4', level: 'L0 ते L2' },
        f4: { name: 'प्लॅटफॉर्म प्रतीक्षा पॉड्स', level: 'स्तर 2' },
      },
    },
    VIR: {
      parkingLevels: 'उत्तर आणि दक्षिण पृष्ठभाग वाहनतळ',
      pickupZone: 'मुख्य अ‍ॅट्रियम कर्ब',
      taxiBay: 'ईस्ट प्लाझा ऑटो आणि कॅब स्टँड',
      appCabPickup: 'बे C1–C3',
      metroLink: 'पश्चिम रेल्वे विरार उपनगरीय स्थानकाशी थेट स्कायवॉक',
      accessibilityNotes: 'ऑडिओ-व्हिज्युअल बोर्डिंग बीकन आणि स्टेप-फ्री स्कायवॉक लिफ्ट.',
      facilities: {
        f1: { name: 'स्वयंचलित सुरक्षा कमान', level: 'कॉन्कोर्स' },
        f2: { name: 'वैद्यकीय आणि प्रथमोपचार कक्ष', level: 'कॉन्कोर्स' },
        f3: { name: 'उच्च-क्षमतेच्या लिफ्ट L1–L3', level: 'सर्व स्तर' },
      },
    },
    BSR: {
      parkingLevels: 'वेस्ट फोरकोर्ट खुले वाहनतळ',
      pickupZone: 'ड्रॉप-ऑफ लेन A',
      taxiBay: 'स्थानक मुख्य पोर्च',
      appCabPickup: 'कर्ब झोन T1',
      metroLink: 'तारापूर आणि पालघरसाठी इलेक्ट्रिक फीडर बसेस',
      accessibilityNotes: 'प्रवेश गेट 1 च्या आतच समर्पित व्हीलचेअर मदत केंद्र.',
      facilities: {
        f1: { name: 'कॉम्पॅक्ट सुरक्षा विभाग', level: 'स्तर 1' },
        f2: { name: 'डिजिटल कॉन्सियर्ज आणि लाउंज', level: 'स्तर 1' },
        f3: { name: 'सुगम्य लिफ्ट E1–E2', level: 'L0 ते L2' },
      },
    },
    VAP: {
      parkingLevels: 'आच्छादित पोडियम आणि पृष्ठभाग वाहनतळ',
      pickupZone: 'ईस्ट अरायव्हल प्लाझा',
      taxiBay: 'साउथ एक्झिट कॅब रँक',
      appCabPickup: 'पिकअप पियर 2',
      metroLink: 'दमण आणि सिलवासासाठी आंतरशहर शटल',
      accessibilityNotes: 'कॉन्कोर्स आणि प्लॅटफॉर्मवर पूर्ण ब्रेल फलक व सुगम्य स्वच्छतागृहे.',
      facilities: {
        f1: { name: 'एक्सप्रेस सुरक्षा रांगा', level: 'कॉन्कोर्स' },
        f2: { name: 'बिझनेस वर्क पॉड्स', level: 'कॉन्कोर्स' },
        f3: { name: 'दुहेरी प्लॅटफॉर्म लिफ्ट', level: 'स्तर 2' },
      },
    },
    BLM: {
      parkingLevels: 'नॉर्थ फोरकोर्ट ग्रीन पार्क',
      pickupZone: 'मेन कॅनोपी बे',
      taxiBay: 'ईस्ट फोरकोर्ट',
      appCabPickup: 'बे A2',
      metroLink: 'नवसारी आणि सापुतारा मार्गासाठी प्रादेशिक EV शटल',
      accessibilityNotes: 'ड्रॉप-ऑफ लेनपासून लिफ्ट लॉबीपर्यंत पायरीविरहित प्रवेश.',
      facilities: {
        f1: { name: 'सुरक्षा आणि स्मार्ट गेट', level: 'स्तर 1' },
        f2: { name: 'कॉन्कोर्स अल्पोपाहार केंद्र', level: 'स्तर 1' },
        f3: { name: 'स्टेप-फ्री लिफ्ट', level: 'सर्व स्तर' },
      },
    },
    SRT: {
      parkingLevels: 'मल्टी-लेव्हल स्वयंचलित पार्क P1–P3',
      pickupZone: 'डायमंड प्लाझा ड्रॉप-ऑफ',
      taxiBay: 'सेंट्रल फोरकोर्ट कॅब टर्मिनल',
      appCabPickup: 'स्मार्ट बे S1–S6',
      metroLink: 'सूरत मेट्रो आणि BRTS शी एकात्मिक फीडर संपर्क',
      accessibilityNotes: 'सुरक्षेपासून दूरच्या कोच बोर्डिंग झोनपर्यंत विनंतीनुसार बगी कार्ट सेवा.',
      facilities: {
        f1: { name: 'उच्च-क्षमता सुरक्षा हॉल', level: 'कॉन्कोर्स' },
        f2: { name: 'डायमंड बिझनेस लाउंज', level: 'कॉन्कोर्स' },
        f3: { name: 'ग्लास लिफ्ट E1–E4', level: 'सर्व स्तर' },
        f4: { name: 'वातानुकूलित प्लॅटफॉर्म पॉड्स', level: 'स्तर 2' },
      },
    },
    BRC: {
      parkingLevels: 'वेस्ट प्लाझा आच्छादित पार्किंग',
      pickupZone: 'नॉर्थ गेट बे',
      taxiBay: 'तळ कॉन्कोर्स ईस्ट',
      appCabPickup: 'अ‍ॅप-कॅब पियर B',
      metroLink: 'अंकलेश्वर आणि भरूच जंक्शनसाठी EV शटल लिंक',
      accessibilityNotes: 'प्रवेश गेटपासून प्लॅटफॉर्म स्क्रीन दारांपर्यंत सुगम्य स्पर्श मार्गदर्शक.',
      facilities: {
        f1: { name: 'एक्स-रे आणि गेट तपासणी', level: 'स्तर 1' },
        f2: { name: 'प्रवासी प्रतीक्षालय', level: 'स्तर 1' },
        f3: { name: 'प्लॅटफॉर्म लिफ्ट L1–L2', level: 'स्तर 2' },
      },
    },
    VDD: {
      parkingLevels: 'तळघर आणि डेक पार्किंग ईस्ट',
      pickupZone: 'हेरिटेज प्लाझा ड्रॉप-ऑफ',
      taxiBay: 'वेस्ट अरायव्हल फोरकोर्ट',
      appCabPickup: 'स्मार्ट झोन V1–V4',
      metroLink: 'वडोदरा जंक्शनकडे थेट कॉन्कोर्स पदपथ',
      accessibilityNotes: 'संपूर्ण स्टेप-फ्री रेल-टू-रेल इंटरचेंज कॉरिडॉर.',
      facilities: {
        f1: { name: 'बहु-लेन सुरक्षा तपासणी', level: 'कॉन्कोर्स' },
        f2: { name: 'एक्झिक्युटिव्ह ट्रान्झिट लाउंज', level: 'कॉन्कोर्स' },
        f3: { name: 'मध्यवर्ती लिफ्ट कोअर L1–L4', level: 'सर्व स्तर' },
      },
    },
    AND: {
      parkingLevels: 'सौर-छत पृष्ठभाग पार्किंग',
      pickupZone: 'मुख्य प्रवेश ड्रॉप-ऑफ',
      taxiBay: 'साउथ कॅनोपी स्टँड',
      appCabPickup: 'बे A1',
      metroLink: 'आणंद आणि नडियादसाठी इलेक्ट्रिक कोच लिंक',
      accessibilityNotes: 'सुरक्षा कक्षात प्राधान्य बोर्डिंग लाउंज आणि व्हीलचेअर एस्कॉर्ट उपलब्ध.',
      facilities: {
        f1: { name: 'सुरक्षा आणि स्मार्ट गेट्स', level: 'स्तर 1' },
        f2: { name: 'कॉन्कोर्स कॅफे आणि Wi-Fi झोन', level: 'स्तर 1' },
        f3: { name: 'हाय-स्पीड लिफ्ट E1–E2', level: 'सर्व स्तर' },
      },
    },
    ADI: {
      parkingLevels: 'मल्टी-मोडल पार्क टॉवर P1–P4',
      pickupZone: 'कालूपुर स्काय-प्लाझा बे',
      taxiBay: 'एकात्मिक भू-वाहतूक डेक',
      appCabPickup: 'स्मार्ट कॅब झोन A1–A6',
      metroLink: 'अहमदाबाद मेट्रो आणि कालूपुर रेल्वेशी थेट स्कायवॉक',
      accessibilityNotes:
        'मेट्रो, भारतीय रेल्वे, BRTS आणि बुलेट ट्रेन प्लॅटफॉर्म जोडणाऱ्या मल्टीमोडल लिफ्ट.',
      facilities: {
        f1: { name: 'स्वयंचलित सुरक्षा आणि बायोमेट्रिक गेट', level: 'कॉन्कोर्स' },
        f2: { name: 'हेरिटेज व्ह्यू एक्झिक्युटिव्ह लाउंज', level: 'कॉन्कोर्स' },
        f3: { name: 'एक्सप्रेस लिफ्ट L1–L6', level: 'सर्व स्तर' },
        f4: { name: 'प्लॅटफॉर्म क्लायमेट पॉड्स', level: 'प्लॅटफॉर्म डेक' },
      },
    },
    SBR: {
      parkingLevels: 'हब ट्विन-टॉवर पार्किंग P1–P5',
      pickupZone: 'चरखा अ‍ॅट्रियम फोरकोर्ट',
      taxiBay: 'ट्रान्झिट हब भू-वाहतूक बे',
      appCabPickup: 'झोन S1–S8',
      metroLink: 'अहमदाबाद मेट्रो आणि साबरमती स्थानकाशी थेट कॉन्कोर्स प्रवेश',
      accessibilityNotes:
        'संवेदनशील मार्गदर्शन आणि इलेक्ट्रिक कॉन्कोर्स बगीसह पूर्णपणे अडथळामुक्त मल्टीमोडल टर्मिनस.',
      facilities: {
        f1: { name: 'टर्मिनस सुरक्षा प्लाझा', level: 'कॉन्कोर्स' },
        f2: { name: 'साबरमती फ्लॅगशिप लाउंज', level: 'कॉन्कोर्स' },
        f3: { name: 'सुगम्य लिफ्ट E1–E6', level: 'सर्व स्तर' },
        f4: { name: 'टर्मिनस प्लॅटफॉर्म स्क्रीन डोअर्स', level: 'प्लॅटफॉर्म डेक' },
      },
    },
  },
};

export function getLocalizedStationContent(
  station: Station,
  lang: LanguageCode
): LocalizedStationContent {
  const langMap = STATION_CONTENT[lang] ?? STATION_CONTENT.en;
  const entry = langMap[station.code];
  if (entry) return entry;
  return {
    parkingLevels: station.parkingInfo.levels,
    pickupZone: station.parkingInfo.pickupZone,
    taxiBay: station.taxiInfo.bayLocation,
    appCabPickup: station.taxiInfo.appCabPickup,
    metroLink: station.taxiInfo.metroLink,
    accessibilityNotes: station.accessibilityNotes,
    facilities: Object.fromEntries(
      (station.facilities || []).map((f) => [f.id, { name: f.name, level: f.level }])
    ),
  };
}

export function getLocalizedFacilityZone(
  zone: StationFacility['zone'],
  lang: LanguageCode
): string {
  return FACILITY_ZONES[lang]?.[zone] ?? FACILITY_ZONES.en[zone] ?? zone;
}
