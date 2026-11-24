const BARANGAYS = [
  'Anilao East',
  'Anilao Proper',
  'Bagalangit',
  'Bulacan',
  'Calamias',
  'Estrella',
  'Gasang',
  'Laurel',
  'Ligaya',
  'Mainaga',
  'Mainit',
  'Majuben',
  'Malimatoc I',
  'Malimatoc II',
  'Nag-Iba',
  'Pilahan',
  'Poblacion',
  'Pulang Lupa',
  'Pulong Anahao',
  'Pulong Balibaguhan',
  'Pulong Niogan',
  'Saguing',
  'Sampaguita',
  'San Francisco',
  'San Jose',
  'San Juan',
  'San Teodoro',
  'Santa Ana',
  'Santa Mesa',
  'Santo Niño',
  'Santo Tomas',
  'Solo',
  'Talaga East',
  'Talaga Proper',
];

const CATEGORIES = [
  { value: 'flood', label: 'Flood' },
  { value: 'fire', label: 'Fire' },
  { value: 'crime', label: 'Crime / security' },
  { value: 'earthquake', label: 'Earthquake' },
  { value: 'landslide', label: 'Landslide' },
  { value: 'typhoon', label: 'Typhoon / strong winds' },
  { value: 'medical', label: 'Medical emergency' },
  { value: 'rescue', label: 'Rescue needed' },
  { value: 'sea_emergency', label: 'Sea / maritime emergency' },
  { value: 'supplies', label: 'Food, water, or shelter' },
  { value: 'other', label: 'Other hazard or need' },
];

const URGENCIES = [
  { value: 'low', label: 'Low', description: 'Needs assistance, but not urgent.' },
  { value: 'medium', label: 'Medium', description: 'Needs help as soon as possible.' },
  { value: 'high', label: 'High', description: 'Urgent - people may be at risk.' },
  { value: 'critical', label: 'Critical', description: 'Life-threatening - needs immediate help.' },
];

const STATUSES = [
  { value: 'new', label: 'New' },
  { value: 'in_progress', label: 'Responding' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

const UNIT_KINDS = [
  { value: 'ambulance', label: 'Ambulance' },
  { value: 'rescue', label: 'Rescue team' },
  { value: 'fire', label: 'Fire truck' },
  { value: 'medical', label: 'Medical team' },
  { value: 'relief', label: 'Relief / supply team' },
  { value: 'other', label: 'Other unit' },
];

const UNIT_STATUSES = [
  { value: 'available', label: 'Available' },
  { value: 'deployed', label: 'Deployed' },
  { value: 'off_duty', label: 'Off duty' },
];

const DISPATCH_STATUSES = [
  { value: 'assigned', label: 'Assigned' },
  { value: 'en_route', label: 'En route' },
  { value: 'on_scene', label: 'On scene' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

const DISPATCH_TRANSITIONS = {
  assigned: ['en_route', 'cancelled'],
  en_route: ['on_scene', 'cancelled'],
  on_scene: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

const DISPATCH_OUTCOMES = [
  { value: 'resolved_on_scene', label: 'Resolved on scene' },
  { value: 'transported', label: 'Transported to hospital' },
  { value: 'referred', label: 'Referred to another office' },
  { value: 'false_alarm', label: 'False alarm' },
  { value: 'unable_to_complete', label: 'Unable to complete' },
  { value: 'other', label: 'Other outcome' },
];

const ACTIVE_DISPATCH_VALUES = ['assigned', 'en_route', 'on_scene'];

const RESPONDER_AGENCIES = [
  {
    value: 'bfp',
    label: 'Bureau of Fire Protection (BFP)',
    shortLabel: 'BFP',
    categories: ['fire'],
  },
  {
    value: 'pnp',
    label: 'Philippine National Police (PNP)',
    shortLabel: 'PNP',
    categories: ['crime'],
  },
  {
    value: 'marine',
    label: 'Marine / Coast Guard (MARINE)',
    shortLabel: 'MARINE',
    categories: ['sea_emergency'],
  },
];

const ACCOUNT_ROLES = [
  { value: 'staff', label: 'MDRRMO personnel - receives and validates reports' },
  { value: 'department_head', label: 'Department head - read-only analytics' },
  { value: 'responder', label: 'Agency responder - incident inbox' },
];

const BARANGAY_VALUES = BARANGAYS.slice();
const CATEGORY_VALUES = CATEGORIES.map((category) => category.value);
const URGENCY_VALUES = URGENCIES.map((urgency) => urgency.value);
const STATUS_VALUES = STATUSES.map((status) => status.value);
const UNIT_KIND_VALUES = UNIT_KINDS.map((unit) => unit.value);
const UNIT_STATUS_VALUES = UNIT_STATUSES.map((status) => status.value);
const DISPATCH_STATUS_VALUES = DISPATCH_STATUSES.map((status) => status.value);
const DISPATCH_OUTCOME_VALUES = DISPATCH_OUTCOMES.map((outcome) => outcome.value);
const ACCOUNT_ROLE_VALUES = ACCOUNT_ROLES.map((role) => role.value);
const RESPONDER_AGENCY_VALUES = RESPONDER_AGENCIES.map((agency) => agency.value);

const URGENCY_RANK = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

function categoryLabel(value) {
  const match = CATEGORIES.find((category) => category.value === value);
  return match ? match.label : value;
}

function urgencyLabel(value) {
  const match = URGENCIES.find((urgency) => urgency.value === value);
  return match ? match.label : value;
}

function statusLabel(value) {
  const match = STATUSES.find((status) => status.value === value);
  return match ? match.label : value;
}

function unitKindLabel(value) {
  const match = UNIT_KINDS.find((unit) => unit.value === value);
  return match ? match.label : value;
}

function unitStatusLabel(value) {
  const match = UNIT_STATUSES.find((status) => status.value === value);
  return match ? match.label : value;
}

function dispatchStatusLabel(value) {
  const match = DISPATCH_STATUSES.find((status) => status.value === value);
  return match ? match.label : value;
}

function outcomeLabel(value) {
  const match = DISPATCH_OUTCOMES.find((outcome) => outcome.value === value);
  return match ? match.label : value;
}

function accountRoleLabel(value) {
  const match = ACCOUNT_ROLES.find((role) => role.value === value);
  return match ? match.label : value;
}

function agencyResponseLabel(value) {
  if (value === 'accepted') return 'Accepted';
  if (value === 'declined') return 'Declined';
  return value || '';
}

function responderAgency(value) {
  return RESPONDER_AGENCIES.find((agency) => agency.value === value) || null;
}

function responderAgencyLabel(value) {
  const match = responderAgency(value);
  return match ? match.label : value;
}

function responderAgencyShortLabel(value) {
  const match = responderAgency(value);
  return match ? match.shortLabel : value;
}

function categoriesForAgency(value) {
  const match = responderAgency(value);
  return match ? match.categories.slice() : [];
}

function agencyForCategory(value) {
  return RESPONDER_AGENCIES.find((agency) => agency.categories.includes(value)) || null;
}

module.exports = {
  BARANGAYS,
  BARANGAY_VALUES,
  CATEGORIES,
  URGENCIES,
  STATUSES,
  UNIT_KINDS,
  UNIT_STATUSES,
  DISPATCH_STATUSES,
  DISPATCH_TRANSITIONS,
  DISPATCH_OUTCOMES,
  ACTIVE_DISPATCH_VALUES,
  RESPONDER_AGENCIES,
  ACCOUNT_ROLES,
  CATEGORY_VALUES,
  URGENCY_VALUES,
  STATUS_VALUES,
  UNIT_KIND_VALUES,
  UNIT_STATUS_VALUES,
  DISPATCH_STATUS_VALUES,
  DISPATCH_OUTCOME_VALUES,
  ACCOUNT_ROLE_VALUES,
  RESPONDER_AGENCY_VALUES,
  URGENCY_RANK,
  categoryLabel,
  urgencyLabel,
  statusLabel,
  unitKindLabel,
  unitStatusLabel,
  dispatchStatusLabel,
  outcomeLabel,
  accountRoleLabel,
  agencyResponseLabel,
  responderAgency,
  responderAgencyLabel,
  responderAgencyShortLabel,
  categoriesForAgency,
  agencyForCategory,
};
