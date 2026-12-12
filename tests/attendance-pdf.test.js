const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { generateAttendancePdf } = require('../lib/attendance-pdf');

const logoBuffer = fs.readFileSync(path.join(__dirname, '..', 'public', 'images', 'camfed-logo.png'));

function attendee(id) {
  return {
    id,
    full_name: `Attendee ${id}`,
    email_address: `attendee${id}@example.org`,
    gender: id % 2 ? 'Female' : 'Male',
    designation: 'Learner',
    organisation: 'CAMFED',
    phone_number: `+260 97 ${String(id).padStart(6, '0')}`,
    nrc_number: `${id}/10/1`,
    district: 'Lusaka',
    latitude: -15.4167,
    longitude: 28.2833,
    gps_accuracy_m: 13,
    mobile_registered_name: `Mobile ${id}`,
    created_at: '2026-12-12T08:30:00.000Z',
  };
}

function pdfText(pdf) {
  const source = pdf.toString('latin1');
  return [...source.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map(match => {
    try {
      const content = zlib.inflateSync(Buffer.from(match[1], 'latin1')).toString('latin1');
      return [...content.matchAll(/\[([\s\S]*?)\]\s*TJ/g)].map(([, tokens]) =>
        [...tokens.matchAll(/<([0-9a-f]+)>/gi)].map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1')).join(''),
      ).join('\n');
    } catch {
      return '';
    }
  }).join('\n');
}

test('creates a branded valid PDF and paginates a large register without missing or duplicate attendees', async () => {
  const attendees = Array.from({ length: 401 }, (_, index) => attendee(index + 1));
  const pdf = await generateAttendancePdf(
    { name: 'PDF regression event', province: 'Lusaka', date: '2026-12-12', venue: 'Lusaka' },
    attendees,
    { logoBuffer },
  );

  const source = pdf.toString('latin1');
  assert.ok(source.startsWith('%PDF-'));
  assert.equal((source.match(/\/Type \/Page\b/g) || []).length, 21);
  assert.ok(source.includes('/Subtype /Image'));
  assert.ok(source.includes('startxref'));
  const extractedText = pdfText(pdf);
  assert.ok(extractedText.includes('GPS Location'));
  assert.ok(extractedText.includes('Date / Time'));
  for (let id = 1; id <= attendees.length; id += 1) {
    const occurrences = extractedText.match(new RegExp(`Attendee ${id}(?=\\n|$)`, 'g')) || [];
    assert.equal(occurrences.length, 1, `attendee ${id} should appear once`);
  }
});

test('keeps PDF generation alive when an uploaded attendee image is unavailable', async () => {
  const record = { ...attendee(1), signature_file: 'missing-signature.png', photo_file: 'missing-photo.jpg' };
  const getImage = async key => {
    if (key === record.signature_file) throw new Error('object unavailable');
    return Buffer.from('invalid image bytes');
  };
  const pdf = await generateAttendancePdf(
    { name: 'Image fallback event', province: 'Lusaka', date: '2026-12-12', venue: 'Lusaka' },
    [record],
    { getImage },
  );

  assert.ok(pdf.toString('latin1').startsWith('%PDF-'));
  assert.ok(pdf.length > 1000);
});

test('embeds valid stored signatures and live photos', async () => {
  const record = { ...attendee(1), signature_file: 'signature.png', photo_file: 'photo.png' };
  const pdf = await generateAttendancePdf(
    { name: 'Images event', province: 'Lusaka', date: '2026-12-12', venue: 'Lusaka' },
    [record],
    { logoBuffer, getImage: async () => logoBuffer },
  );

  const source = pdf.toString('latin1');
  assert.ok(source.startsWith('%PDF-'));
  assert.ok((source.match(/\/Subtype \/Image/g) || []).length >= 2);
});

test('rejects empty registers with a useful error', async () => {
  await assert.rejects(
    generateAttendancePdf({ name: 'Empty event' }, []),
    /No attendee records are available/,
  );
});
