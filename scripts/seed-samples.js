const fs = require('fs');
const path = require('path');
const config = require('../src/config');
const { db, withTransaction, pool, initDb } = require('../src/db');
const { BARANGAYS, CATEGORY_VALUES } = require('../src/constants');

const SAMPLE_COUNT = 50;
const SAMPLE_PREFIX = 'MDR-D';

const FIRST_NAMES = [
  'Maria', 'Jose', 'Ana', 'Paolo', 'Rosa', 'Miguel', 'Liza', 'Carlo',
  'Grace', 'Ramon', 'Cristina', 'Dennis', 'Elena', 'Ferdinand', 'Gloria',
  'Hector', 'Irene', 'Joel', 'Karen', 'Leonardo', 'Marites', 'Nestor',
  'Olivia', 'Pedro', 'Rowena', 'Samuel', 'Teresa', 'Victor', 'Wilma', 'Xander',
];

const LAST_NAMES = [
  'Santos', 'Reyes', 'Cruz', 'Garcia', 'Mendoza', 'Torres', 'Flores',
  'Ramos', 'Gonzales', 'Bautista', 'Aquino', 'Villanueva', 'Navarro',
  'Domingo', 'Salazar', 'Castillo', 'Fernandez', 'Pascual', 'Rivera', 'Delos Reyes',
];

const LOCATIONS = [
  'Purok 1', 'Purok 2', 'Purok 3', 'Purok 4', 'Purok 5', 'Purok 6',
  'Sitio Ilaya', 'Sitio Ibaba', 'Near the barangay hall',
  'Near the elementary school', 'Along the national road', 'Coastal area',
  'Hillside area', 'Riverside', 'Near the covered court',
];

const SAMPLE_UNITS = [
  { name: 'Ambulance 1', kind: 'ambulance', contact: '0917 100 2001', notes: 'Advanced life support; 2 paramedics, oxygen, and stretcher.', status: 'available' },
  { name: 'Ambulance 2', kind: 'ambulance', contact: '0917 100 2002', notes: 'Basic life support; 1 driver, 1 EMT, and first aid supplies.', status: 'available' },
  { name: 'Rescue Team Alpha', kind: 'rescue', contact: '0917 200 3001', notes: 'Extrication tools, ropes, life vests, and 6 responders.', status: 'available' },
  { name: 'Rescue Team Bravo', kind: 'rescue', contact: '0917 200 3002', notes: 'Flood rescue boat and 4 responders.', status: 'off_duty' },
  { name: 'Fire Truck 1', kind: 'fire', contact: '0917 300 4001', notes: '1,000L water tank, hoses, and 5 firefighters.', status: 'available' },
  { name: 'Fire Truck 2', kind: 'fire', contact: '0917 300 4002', notes: 'Backup pumper with a crew on standby.', status: 'off_duty' },
  { name: 'Medical Team 1', kind: 'medical', contact: '0917 400 5001', notes: 'Nurse and doctor on call; triage and first aid kits.', status: 'available' },
  { name: 'Relief Team 1', kind: 'relief', contact: '0917 500 6001', notes: 'Food packs, drinking water, and tarpaulins.', status: 'available' },
  { name: 'Relief Team 2', kind: 'relief', contact: '0917 500 6002', notes: 'Family food packs and blankets; 3 staff.', status: 'off_duty' },
  { name: 'Logistics Team', kind: 'other', contact: '0917 600 7001', notes: 'Generator, lighting, radio equipment, and a supply truck.', status: 'available' },
];

const CATEGORY_CONTENT = {
  flood: [
    {
      subject: 'Floodwater rising near homes',
      message: 'Continuous rain has caused floodwater to reach the houses here. Families need help moving to higher ground.',
    },
    {
      subject: 'Street flooding after heavy rain',
      message: 'The street is impassable because of knee-deep floodwater. Elderly residents cannot leave their homes.',
    },
    {
      subject: 'Flooded houses need evacuation',
      message: 'Several houses are already flooded and the water is still rising. We are requesting evacuation assistance.',
    },
  ],
  fire: [
    {
      subject: 'Fire spreading through nearby houses',
      message: 'A fire started in a neighboring house and is spreading quickly. We need the fire team immediately.',
    },
    {
      subject: 'Smoke coming from a residential building',
      message: 'Thick smoke is coming from a residential building. Residents are outside and waiting for responders.',
    },
    {
      subject: 'Grass fire near homes',
      message: 'A grass fire is moving toward the houses because of strong winds. Please send a fire truck.',
    },
  ],
  earthquake: [
    {
      subject: 'Cracks found after earthquake',
      message: 'Large cracks appeared on the walls of our house after the earthquake. We are afraid it may collapse.',
    },
    {
      subject: 'Building damaged by earthquake',
      message: 'Part of a building was damaged during the earthquake. We need responders to check the area for safety.',
    },
    {
      subject: 'People trapped after earthquake',
      message: 'Some residents are trapped inside a damaged structure after the earthquake. Please send rescue teams.',
    },
  ],
  landslide: [
    {
      subject: 'Landslide blocking the road',
      message: 'A landslide has blocked the road and some houses are near the slope. We need help clearing the area.',
    },
    {
      subject: 'Soil collapsing behind houses',
      message: 'The ground behind our houses is collapsing after days of rain. Families are worried about a larger landslide.',
    },
    {
      subject: 'Rocks and mud fell near homes',
      message: 'Rocks and mud fell near the houses on the hillside. We are requesting inspection and assistance.',
    },
  ],
  typhoon: [
    {
      subject: 'Roof torn off by strong winds',
      message: 'Strong winds from the typhoon tore off our roof. We need shelter materials and assistance.',
    },
    {
      subject: 'Fallen tree blocking houses',
      message: 'A large tree fell on the houses during the storm. Residents need help removing the debris.',
    },
    {
      subject: 'Families affected by typhoon',
      message: 'Several families lost their roofs and belongings during the typhoon. We are requesting relief assistance.',
    },
  ],
  medical: [
    {
      subject: 'Elderly resident needs medical help',
      message: 'An elderly resident is having difficulty breathing and needs medical assistance immediately.',
    },
    {
      subject: 'Person injured and unable to walk',
      message: 'A resident was injured and cannot walk. We need an ambulance or medical team to help.',
    },
    {
      subject: 'Child with high fever',
      message: 'A child has a very high fever and is becoming weak. The family is requesting medical help.',
    },
  ],
  rescue: [
    {
      subject: 'Person stranded in flooded area',
      message: 'A resident is stranded in a flooded area and cannot reach higher ground. Please send a rescue team.',
    },
    {
      subject: 'Family trapped inside their home',
      message: 'A family is trapped inside their home because of debris. We need rescue assistance right away.',
    },
    {
      subject: 'Resident stuck near the river',
      message: 'A resident is stuck near the river after the water level rose. We are requesting immediate rescue.',
    },
  ],
  supplies: [
    {
      subject: 'Families need food and water',
      message: 'Several families have run out of food and drinking water. We are requesting relief supplies.',
    },
    {
      subject: 'Request for shelter materials',
      message: 'Our homes were damaged and we need tarpaulins, blankets, and shelter materials.',
    },
    {
      subject: 'Drinking water needed for evacuees',
      message: 'The evacuation area needs more drinking water and food packs for the affected families.',
    },
  ],
  other: [
    {
      subject: 'Fallen electric post blocking the road',
      message: 'A fallen electric post is blocking the road and the wires are still hanging low. Please send a team.',
    },
    {
      subject: 'Dangerous debris near the school',
      message: 'There is dangerous debris near the school that may hurt children. We need help clearing it.',
    },
    {
      subject: 'Assistance for isolated residents',
      message: 'Some residents are isolated after the road was damaged. They need assistance and supplies.',
    },
  ],
};

function mulberry32(seed) {
  let value = seed >>> 0;
  return function next() {
    value += 0x6D2B79F5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = mulberry32(20261103);

function pick(items) {
  return items[Math.floor(random() * items.length)];
}

function randInt(min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

function shuffle(items) {
  const copy = items.slice();
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [copy[index], copy[target]] = [copy[target], copy[index]];
  }
  return copy;
}

function buildPool(values, count) {
  const pool = [];
  for (let index = 0; index < count; index += 1) {
    pool.push(values[index % values.length]);
  }
  return shuffle(pool);
}

function categoryPool() {
  return buildPool(CATEGORY_VALUES, SAMPLE_COUNT);
}

function statusPool() {
  return shuffle([
    ...Array(12).fill('new'),
    ...Array(8).fill('in_progress'),
    ...Array(18).fill('resolved'),
    ...Array(12).fill('closed'),
  ]);
}

function urgencyPool() {
  return shuffle([
    ...Array(8).fill('critical'),
    ...Array(14).fill('high'),
    ...Array(18).fill('medium'),
    ...Array(10).fill('low'),
  ]);
}

function phoneFor(index) {
  const digits = String(randInt(10000000, 99999999));
  return `09${String(index % 10)}${digits}`.slice(0, 11);
}

function emailFor(first, last, index) {
  if (index % 3 !== 0) return null;
  return `${first}.${last}${index}@example.com`.toLowerCase().replace(/[^a-z0-9.@]/g, '');
}

function peopleFor(category) {
  if (random() < 0.15) return null;
  const ranges = {
    supplies: [3, 12],
    flood: [2, 15],
    typhoon: [2, 20],
    fire: [1, 8],
    medical: [1, 5],
    rescue: [1, 5],
    earthquake: [1, 20],
    landslide: [1, 15],
    other: [1, 10],
  };
  const [min, max] = ranges[category] || [1, 10];
  return randInt(min, max);
}

function adminResponseFor(status) {
  if (status === 'in_progress') {
    return 'A response team has been assigned and is on the way. Please stay in a safe place and keep your phone reachable.';
  }
  if (status === 'resolved') {
    return 'The response team has completed the operation. Please contact the MDRRMO office if you need further assistance.';
  }
  if (status === 'closed') {
    return 'This request has been closed after follow-up with the requester. Thank you for contacting MDRRMO.';
  }
  return null;
}

function eventDetailFor(status) {
  if (status === 'in_progress') return 'Request validated and marked responding by MDRRMO personnel.';
  if (status === 'resolved') return 'Request marked resolved by MDRRMO personnel.';
  if (status === 'closed') return 'Request closed by MDRRMO personnel.';
  return 'Assistance request submitted';
}

function buildSamples() {
  const categories = categoryPool();
  const statuses = statusPool();
  const urgencies = urgencyPool();
  const now = Date.now();

  return Array.from({ length: SAMPLE_COUNT }, (_, index) => {
    const number = index + 1;
    const category = categories[index];
    const status = statuses[index];
    const content = pick(CATEGORY_CONTENT[category] || CATEGORY_CONTENT.other);
    const first = pick(FIRST_NAMES);
    const last = pick(LAST_NAMES);
    const barangay = pick(BARANGAYS);
    const location = pick(LOCATIONS);
    const createdAt = new Date(now - randInt(0, 40) * 86400000 - randInt(0, 23) * 3600000);
    const openHours = randInt(1, status === 'new' ? 2 : status === 'closed' ? 96 : 24);
    const updatedAt = new Date(Math.min(createdAt.getTime() + openHours * 3600000, now));

    return {
      reference: `${SAMPLE_PREFIX}${String(number).padStart(5, '0')}`,
      name: `${first} ${last}`,
      phone: phoneFor(number),
      email: emailFor(first, last, number),
      barangay,
      location,
      category,
      urgency: urgencies[index],
      people_affected: peopleFor(category),
      subject: content.subject,
      message: `${content.message} Reported from ${location}, ${barangay}.`,
      status,
      admin_response: adminResponseFor(status),
      created_at: createdAt.toISOString(),
      updated_at: updatedAt.toISOString(),
    };
  });
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function writeDataset(samples) {
  const columns = [
    'reference', 'name', 'phone', 'email', 'barangay', 'location', 'category',
    'urgency', 'people_affected', 'subject', 'message', 'status',
    'admin_response', 'created_at', 'updated_at',
  ];
  const lines = [columns.join(',')];
  for (const sample of samples) {
    lines.push(columns.map((column) => csvCell(sample[column])).join(','));
  }
  const target = path.join(config.root, 'data', 'sample-reports.csv');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, `${lines.join('\n')}\n`, 'utf8');
  return target;
}

async function seed(samples) {
  return withTransaction(async (tx) => {
    const exists = tx.prepare('SELECT 1 AS found FROM reports WHERE reference = ?');
    const insertReport = tx.prepare(`
      INSERT INTO reports (
        reference, name, phone, email, barangay, location, category, urgency,
        people_affected, subject, message, status, admin_response, ip,
        created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      RETURNING id
    `);
    const insertEvent = tx.prepare(`
      INSERT INTO report_events (report_id, action, detail, actor, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);

    let inserted = 0;
    let skipped = 0;

    for (const sample of samples) {
      if (await exists.get(sample.reference)) {
        skipped += 1;
        continue;
      }

      const result = await insertReport.run(
        sample.reference,
        sample.name,
        sample.phone,
        sample.email,
        sample.barangay,
        sample.location,
        sample.category,
        sample.urgency,
        sample.people_affected,
        sample.subject,
        sample.message,
        sample.status,
        sample.admin_response,
        'seed:sample',
        sample.created_at,
        sample.updated_at
      );

      await insertEvent.run(
        result.rows[0].id,
        'created',
        'Assistance request submitted',
        'requester',
        sample.created_at
      );

      if (sample.status !== 'new') {
        await insertEvent.run(
          result.rows[0].id,
          'updated',
          eventDetailFor(sample.status),
          'MDRRMO personnel',
          sample.updated_at
        );
      }

      inserted += 1;
    }

    return { inserted, skipped };
  });
}

async function seedUnits(units) {
  return withTransaction(async (tx) => {
    const exists = tx.prepare('SELECT 1 AS found FROM response_units WHERE name = ?');
    const insertUnit = tx.prepare(`
      INSERT INTO response_units (name, kind, contact, notes, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const now = new Date().toISOString();
    let inserted = 0;
    let skipped = 0;

    for (const unit of units) {
      if (await exists.get(unit.name)) {
        skipped += 1;
        continue;
      }

      await insertUnit.run(
        unit.name,
        unit.kind,
        unit.contact,
        unit.notes,
        unit.status,
        now,
        now
      );
      inserted += 1;
    }

    return { inserted, skipped };
  });
}

async function main() {
  await initDb();

  const samples = buildSamples();
  const units = await seedUnits(SAMPLE_UNITS);
  const { inserted, skipped } = await seed(samples);
  const stored = await db.prepare(`
    SELECT reference, name, phone, email, barangay, location, category, urgency,
           people_affected, subject, message, status, admin_response, created_at, updated_at
    FROM reports
    WHERE reference LIKE 'MDR-D%'
    ORDER BY reference ASC
  `).all();
  const csvPath = writeDataset(stored);

  console.log(`Sample dataset written to ${path.relative(config.root, csvPath)}.`);
  console.log(`Inserted ${inserted} sample request${inserted === 1 ? '' : 's'} (${skipped} already present).`);
  console.log(`Inserted ${units.inserted} sample unit${units.inserted === 1 ? '' : 's'} (${units.skipped} already present).`);
  console.log('Sample references use the MDR-D prefix.');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
