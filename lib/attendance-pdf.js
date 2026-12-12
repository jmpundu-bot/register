const PDFDocument = require('pdfkit');

const PAGE = { size: 'A4', layout: 'landscape', margins: { top: 28, bottom: 28, left: 28, right: 28 } };
const COLUMNS = [22, 75, 85, 34, 49, 60, 46, 48, 43, 57, 70, 50, 60, 70];
const HEADERS = ['No.', 'Full Name', 'Email Address', 'Gender', 'Designation', 'Organisation', 'Phone', 'NRC Number', 'District', 'GPS Location', 'Mobile Name', 'Signature', 'Date / Time', 'Live Photo'];
const TABLE_X = 28;
const ROW_HEIGHT = 21;
const ROWS_PER_PAGE = 20;
const PAGE_BOTTOM = 535;

function pdfText(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00a0/g, ' ')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\u0000-\u00ff]/g, '?');
}
function isPng(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
}

function isJpeg(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

function formatDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return pdfText(value);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lusaka', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(date);
}

function formatGps(attendee) {
  if (attendee.latitude == null || attendee.longitude == null) return '';
  const latitude = Number(attendee.latitude);
  const longitude = Number(attendee.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return '';
  const accuracy = Number(attendee.gps_accuracy_m);
  const accuracyText = attendee.gps_accuracy_m != null && Number.isFinite(accuracy) && accuracy >= 0 ? ` +/-${Math.round(accuracy)}m` : '';
  return `${latitude.toFixed(5)}, ${longitude.toFixed(5)}${accuracyText}`;
}

function fitText(doc, value, x, y, width, options = {}) {
  const size = options.size || 6;
  doc.font(options.font || 'Helvetica').fontSize(size);
  doc.text(pdfText(value), x, y, {
    width,
    height: options.height || 12,
    ellipsis: true,
    align: options.align || 'left',
    lineBreak: false,
    continued: false,
  });
}

async function generateAttendancePdf(event, attendees, { getImage, logoBuffer } = {}) {
  if (!Array.isArray(attendees) || attendees.length === 0) throw new Error('No attendee records are available for this event.');

  const doc = new PDFDocument({ ...PAGE, bufferPages: false });
  const chunks = [];
  const finished = new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk));
    doc.once('end', () => resolve(Buffer.concat(chunks)));
    doc.once('error', reject);
  });
  // Attach a rejection handler immediately; PDFKit can emit an error while
  // attendee images are still being fetched before the returned promise is awaited.
  finished.catch(() => {});
  let pageNumber = 1;
  const printableWidth = doc.page.width - PAGE.margins.left - PAGE.margins.right;
  const scale = printableWidth / COLUMNS.reduce((sum, width) => sum + width, 0);
  const cols = COLUMNS.map(width => width * scale);
  const logo = isPng(logoBuffer) || isJpeg(logoBuffer) ? logoBuffer : null;

  function pageWatermark() {
    if (!logo) return;
    doc.save();
    doc.opacity(0.08);
    doc.image(logo, 170, 180, { fit: [650, 325], align: 'center', valign: 'center' });
    doc.restore();
  }

  function pageHeader() {
    pageWatermark();
    if (logo) doc.image(logo, 28, 22, { fit: [115, 45] });
    doc.font('Helvetica-Bold').fontSize(16).text('CAMFED ATTENDANCE REGISTER', 155, 28, { width: 600, align: 'center' });
    doc.font('Helvetica').fontSize(9).text(pdfText(event.name), 155, 49, { width: 600, align: 'center', ellipsis: true });
    doc.fontSize(8).text(pdfText(`Province: ${event.province || 'Lusaka'}    Date: ${event.date || ''}    Venue: ${event.venue || ''}    Total: ${attendees.length}`), 155, 64, { width: 600, align: 'center', ellipsis: true });
    doc.font('Helvetica-Bold').fontSize(6).fillColor('#087742').text('Learn, Thrive & Lead for Change', 760, 47, { width: 54, align: 'center' }).fillColor('#000000');

    let x = TABLE_X;
    HEADERS.forEach((header, index) => {
      doc.rect(x, 82, cols[index], 20).stroke();
      fitText(doc, header, x + 2, 87, cols[index] - 4, { font: 'Helvetica-Bold', size: 5.8, height: 10, align: 'center' });
      x += cols[index];
    });
  }

  function pageFooter() {
    doc.font('Helvetica').fontSize(7).text(`CAMFED Attendance Register  |  Page ${pageNumber}`, 28, 550, { width: printableWidth, align: 'center' });
  }

  function nextPage() {
    pageFooter();
    doc.addPage(PAGE);
    pageNumber += 1;
    pageHeader();
  }

  try {
    pageHeader();
    let y = 102;
    let rowOnPage = 0;
    for (const [index, attendee] of attendees.entries()) {
      if (rowOnPage >= ROWS_PER_PAGE || y + ROW_HEIGHT > PAGE_BOTTOM) {
        nextPage();
        y = 102;
        rowOnPage = 0;
      }

      const values = [
        index + 1,
        attendee.full_name,
        attendee.email_address,
        attendee.gender,
        attendee.designation,
        attendee.organisation,
        attendee.phone_number,
        attendee.nrc_number,
        attendee.district,
        formatGps(attendee),
        attendee.mobile_registered_name,
        '',
        formatDateTime(attendee.created_at),
        '',
      ];

      let x = TABLE_X;
      for (const [column, value] of values.entries()) {
        doc.rect(x, y, cols[column], ROW_HEIGHT).stroke();
        if (column === 11 || column === 13) {
          const imageKey = column === 11 ? attendee.signature_file : attendee.photo_file;
          if (imageKey && getImage) {
            try {
              const image = await getImage(imageKey);
              if (isPng(image) || isJpeg(image)) {
                const padding = column === 11 ? 4 : 2;
                doc.image(image, x + 4, y + padding, {
                  fit: [cols[column] - 8, ROW_HEIGHT - padding * 2],
                  align: 'center', valign: 'center',
                });
              }
            } catch (error) {
              console.error(`Skipping unreadable ${column === 11 ? 'signature' : 'live photo'} for attendee ${attendee.id}:`, error.message);
            }
          }
        } else {
          const fontSize = column === 1 || column === 2 ? 5.2 : column === 9 || column === 12 ? 4.8 : 5.5;
          fitText(doc, value, x + 2, y + 5, cols[column] - 4, { size: fontSize, height: 11, align: column === 0 || column === 9 || column === 12 ? 'center' : 'left' });
        }
        x += cols[column];
      }
      y += ROW_HEIGHT;
      rowOnPage += 1;
    }

    pageFooter();
    doc.end();
  } catch (error) {
    doc.destroy(error);
    await finished.catch(() => {});
    throw error;
  }

  return finished;
}

module.exports = { generateAttendancePdf };
