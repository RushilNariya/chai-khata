const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { getTodayDate } = require('../utils/orders');

function styleHeaderRow(row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF142B4A' },
  };
  row.alignment = { vertical: 'middle' };
  row.height = 22;
}

function expandOrderItems(ord) {
  const items = [];
  if (Number(ord.tea_price) > 0) {
    items.push({
      item: `Rs.${ord.tea_price} Chai`,
      quantity: 1,
      amount: Number(ord.tea_price),
    });
  }
  if (Number(ord.gathiya_qty) > 0) {
    items.push({
      item: 'Gathiya',
      quantity: Number(ord.gathiya_qty),
      amount: Number(ord.gathiya_qty) * 5,
    });
  }
  if (Number(ord.wafers_qty) > 0) {
    items.push({
      item: 'Wafers',
      quantity: Number(ord.wafers_qty),
      amount: Number(ord.wafers_qty) * 5,
    });
  }
  return items;
}

async function buildMemberExcelBuffer(analytics) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Chai Khata';
  wb.created = new Date();

  const summarySheet = wb.addWorksheet('Item-wise Summary');
  summarySheet.columns = [
    { header: 'Field', key: 'field', width: 28 },
    { header: 'Value', key: 'value', width: 28 },
    { header: 'Amount (INR)', key: 'amount', width: 16 },
  ];
  styleHeaderRow(summarySheet.getRow(1));
  summarySheet.addRow({ field: 'Application', value: 'Chai Khata', amount: '' });
  summarySheet.addRow({ field: 'Member Name', value: analytics.member.name, amount: '' });
  summarySheet.addRow({
    field: 'Date Range',
    value: `${analytics.range.label} (${analytics.range.startDate} to ${analytics.range.endDate})`,
    amount: '',
  });
  summarySheet.addRow({ field: 'Generated On', value: getTodayDate(), amount: '' });
  summarySheet.addRow({
    field: 'Accepted Orders',
    value: analytics.summary.acceptedOrderCount,
    amount: analytics.summary.grandTotal,
  });
  summarySheet.addRow({ field: '', value: '', amount: '' });

  const itemHdr = summarySheet.addRow({ field: 'Item', value: 'Quantity', amount: 'Amount (INR)' });
  styleHeaderRow(itemHdr);
  for (const it of analytics.itemBreakdown) {
    summarySheet.addRow({
      field: it.label.replace('₹', 'Rs.'),
      value: `${it.quantity} ${it.unit}`,
      amount: it.amount,
    });
  }
  const totalRow = summarySheet.addRow({
    field: 'Grand Total',
    value: `${analytics.summary.totalChaiCups} chai, ${analytics.summary.gathiyaPackets} gathiya, ${analytics.summary.wafersPackets} wafers`,
    amount: analytics.summary.grandTotal,
  });
  totalRow.font = { bold: true };
  summarySheet.getColumn('amount').numFmt = '"₹"#,##0';

  const dailySheet = wb.addWorksheet('Daily Expense Summary');
  dailySheet.columns = [
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Accepted Orders', key: 'orderCount', width: 16 },
    { header: 'Chai Cups', key: 'teaCups', width: 12 },
    { header: 'Gathiya (pkts)', key: 'gathiyaPackets', width: 15 },
    { header: 'Wafers (pkts)', key: 'wafersPackets', width: 15 },
    { header: 'Total (INR)', key: 'totalAmount', width: 14 },
  ];
  styleHeaderRow(dailySheet.getRow(1));
  for (const d of analytics.dailyBreakdown) {
    dailySheet.addRow(d);
  }
  dailySheet.getColumn('totalAmount').numFmt = '"₹"#,##0';

  const orderSheet = wb.addWorksheet('Order Details');
  orderSheet.columns = [
    { header: 'Order ID', key: 'id', width: 12 },
    { header: 'Date', key: 'order_date', width: 14 },
    { header: 'Tea (INR)', key: 'tea_price', width: 12 },
    { header: 'Gathiya', key: 'gathiya_qty', width: 10 },
    { header: 'Wafers', key: 'wafers_qty', width: 10 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Amount (INR)', key: 'total_amount', width: 14 },
  ];
  styleHeaderRow(orderSheet.getRow(1));
  for (const o of analytics.orders) {
    orderSheet.addRow({
      id: `#${String(o.id).padStart(3, '0')}`,
      order_date: o.order_date,
      tea_price: Number(o.tea_price),
      gathiya_qty: Number(o.gathiya_qty),
      wafers_qty: Number(o.wafers_qty),
      status: o.status,
      total_amount: Number(o.total_amount),
    });
  }
  orderSheet.getColumn('total_amount').numFmt = '"₹"#,##0';

  return wb.xlsx.writeBuffer();
}

async function buildGroupExcelBuffer(group) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Chai Khata';
  wb.created = new Date();

  // 1. Overall Summary
  const s1 = wb.addWorksheet('Overall Summary');
  s1.columns = [
    { header: 'Metric', key: 'metric', width: 30 },
    { header: 'Value', key: 'value', width: 34 },
  ];
  styleHeaderRow(s1.getRow(1));
  s1.addRow({ metric: 'Application', value: 'Chai Khata — Group Analytics' });
  s1.addRow({
    metric: 'Date Range',
    value: `${group.range.label} (${group.range.startDate} to ${group.range.endDate})`,
  });
  s1.addRow({ metric: 'Generated On', value: getTodayDate() });
  s1.addRow({ metric: 'Accepted Orders', value: group.summary.acceptedOrderCount });
  s1.addRow({ metric: 'Total Chai Cups', value: group.summary.totalChaiCups });
  s1.addRow({ metric: 'Total Gathiya Packets', value: group.summary.gathiyaPackets });
  s1.addRow({ metric: 'Total Wafers Packets', value: group.summary.wafersPackets });
  s1.addRow({ metric: 'Average Spending / Day (INR)', value: group.summary.averagePerDay });
  const gtRow = s1.addRow({ metric: 'Grand Total (INR)', value: group.summary.grandTotal });
  gtRow.font = { bold: true };

  // 2. Item-wise Analysis
  const s2 = wb.addWorksheet('Item-wise Analysis');
  s2.columns = [
    { header: 'Item', key: 'label', width: 20 },
    { header: 'Quantity', key: 'quantity', width: 14 },
    { header: 'Unit', key: 'unit', width: 12 },
    { header: 'Total Amount (INR)', key: 'amount', width: 18 },
  ];
  styleHeaderRow(s2.getRow(1));
  for (const it of group.itemBreakdown) {
    s2.addRow({
      label: it.label.replace('₹', 'Rs.'),
      quantity: it.quantity,
      unit: it.unit,
      amount: it.amount,
    });
  }
  const s2Total = s2.addRow({
    label: 'Grand Total',
    quantity: '',
    unit: '',
    amount: group.summary.grandTotal,
  });
  s2Total.font = { bold: true };
  s2.getColumn('amount').numFmt = '"₹"#,##0';

  // 3. Member-wise Summary
  const s3 = wb.addWorksheet('Member-wise Summary');
  s3.columns = [
    { header: 'Member', key: 'name', width: 18 },
    { header: 'Accepted Orders', key: 'orderCount', width: 16 },
    { header: 'Chai Cups', key: 'teaCups', width: 12 },
    { header: 'Gathiya (pkts)', key: 'gathiyaPackets', width: 15 },
    { header: 'Wafers (pkts)', key: 'wafersPackets', width: 15 },
    { header: 'Total Amount (INR)', key: 'totalAmount', width: 18 },
    { header: 'Share (%)', key: 'sharePercent', width: 12 },
  ];
  styleHeaderRow(s3.getRow(1));
  for (const m of group.memberBreakdown) {
    s3.addRow(m);
  }
  s3.getColumn('totalAmount').numFmt = '"₹"#,##0';

  // 4. Daily Summary
  const s4 = wb.addWorksheet('Daily Summary');
  s4.columns = [
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Accepted Orders', key: 'orderCount', width: 16 },
    { header: 'Chai Cups', key: 'teaCups', width: 12 },
    { header: 'Gathiya (pkts)', key: 'gathiyaPackets', width: 15 },
    { header: 'Wafers (pkts)', key: 'wafersPackets', width: 15 },
    { header: 'Total Amount (INR)', key: 'totalAmount', width: 18 },
  ];
  styleHeaderRow(s4.getRow(1));
  for (const d of group.dailyBreakdown) {
    s4.addRow(d);
  }
  s4.getColumn('totalAmount').numFmt = '"₹"#,##0';

  // 5. Complete Order History
  const s5 = wb.addWorksheet('Complete Order History');
  s5.columns = [
    { header: 'Order ID', key: 'id', width: 12 },
    { header: 'Date', key: 'order_date', width: 14 },
    { header: 'Member', key: 'member_name', width: 16 },
    { header: 'Tea (INR)', key: 'tea_price', width: 12 },
    { header: 'Gathiya', key: 'gathiya_qty', width: 10 },
    { header: 'Wafers', key: 'wafers_qty', width: 10 },
    { header: 'Total (INR)', key: 'total_amount', width: 14 },
  ];
  styleHeaderRow(s5.getRow(1));
  for (const o of group.acceptedOrders) {
    s5.addRow({
      id: `#${String(o.id).padStart(3, '0')}`,
      order_date: o.order_date,
      member_name: o.member_name,
      tea_price: Number(o.tea_price),
      gathiya_qty: Number(o.gathiya_qty),
      wafers_qty: Number(o.wafers_qty),
      total_amount: Number(o.total_amount),
    });
  }
  s5.getColumn('total_amount').numFmt = '"₹"#,##0';

  return wb.xlsx.writeBuffer();
}

function renderPdfTable(doc, columns, rows, totalRow) {
  const startX = doc.page.margins.left;
  const rowHeight = 20;

  const ensureSpace = (needed = 28) => {
    if (doc.y + needed > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
    }
  };

  const drawRow = (cells, isHeader = false, isBold = false) => {
    ensureSpace(rowHeight + 4);
    const y = doc.y;
    if (isHeader) {
      const totalWidth = columns.reduce((s, c) => s + c.width, 0);
      doc.rect(startX, y, totalWidth, rowHeight).fill('#142B4A');
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9);
    } else {
      doc.fillColor('#17263B').font(isBold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    }

    let x = startX;
    columns.forEach((col, idx) => {
      doc.text(String(cells[idx] ?? ''), x + 5, y + 5, {
        width: col.width - 10,
        align: col.align || 'left',
        ellipsis: true,
        lineBreak: false,
      });
      x += col.width;
    });

    doc.y = y + rowHeight;
    if (!isHeader) {
      const totalWidth = columns.reduce((s, c) => s + c.width, 0);
      doc
        .moveTo(startX, doc.y)
        .lineTo(startX + totalWidth, doc.y)
        .strokeColor('#E4EAF2')
        .lineWidth(0.5)
        .stroke();
    }
  };

  drawRow(
    columns.map((c) => c.header),
    true
  );
  for (const r of rows) {
    drawRow(r, false, false);
  }
  if (totalRow) {
    drawRow(totalRow, false, true);
  }
  doc.moveDown(0.8);
}

function formatPrettyDate(isoDate) {
  if (!isoDate) return '';
  try {
    const [y, m, d] = String(isoDate).slice(0, 10).split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString('en-GB', {
      timeZone: 'UTC',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return String(isoDate);
  }
}

function formatMoney(val) {
  return `Rs.${Number(val || 0).toFixed(2)}`;
}

function createPdfBuffer(drawFn) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 42, size: 'A4', bufferPages: true });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    drawFn(doc);
    doc.end();
  });
}

function drawStatementHeader(doc, { reportType, subjectLine, range }) {
  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const topY = doc.y;

  doc.fillColor('#142B4A').font('Helvetica-Bold').fontSize(20).text('Chai Khata', left, topY);
  doc
    .fillColor('#385B83')
    .font('Helvetica-Bold')
    .fontSize(9.5)
    .text(reportType, left, topY + 2, { width, align: 'right' });
  doc
    .fillColor('#748197')
    .font('Helvetica')
    .fontSize(8.5)
    .text(`Generated ${formatPrettyDate(getTodayDate())}`, left, topY + 14, {
      width,
      align: 'right',
    });

  doc
    .fillColor('#385B83')
    .font('Helvetica')
    .fontSize(9.5)
    .text(
      `${subjectLine}   |   Reporting period: ${range.label} (${formatPrettyDate(
        range.startDate
      )} - ${formatPrettyDate(range.endDate)})`,
      left,
      topY + 28,
      { width }
    );

  const lineY = topY + 46;
  doc
    .moveTo(left, lineY)
    .lineTo(left + width, lineY)
    .strokeColor('#E4EAF2')
    .lineWidth(1)
    .stroke();
  doc.y = lineY + 12;
}

function drawKpiRow(doc, cards) {
  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const y = doc.y;
  const height = 52;
  const colW = width / cards.length;

  doc.roundedRect(left, y, width, height, 6).fillAndStroke('#F8FAFD', '#E4EAF2');

  cards.forEach((c, idx) => {
    const x = left + idx * colW;
    if (idx > 0) {
      doc
        .moveTo(x, y)
        .lineTo(x, y + height)
        .strokeColor('#E4EAF2')
        .lineWidth(0.8)
        .stroke();
    }
    doc
      .fillColor('#748197')
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .text(c.label.toUpperCase(), x + 12, y + 10, { width: colW - 24 });
    doc
      .fillColor('#142B4A')
      .font('Helvetica-Bold')
      .fontSize(15)
      .text(c.value, x + 12, y + 24, { width: colW - 24 });
  });

  doc.y = y + height + 16;
}

function drawConsumptionSummary(doc, itemBreakdown, summary) {
  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  doc.fillColor('#142B4A').font('Helvetica-Bold').fontSize(12).text('Consumption summary', left);
  doc.moveDown(0.4);

  const visibleItems = itemBreakdown.filter((it) => it.quantity > 0);
  const rows = (visibleItems.length > 0 ? visibleItems : itemBreakdown).map((it) => [
    it.label.replace('₹', 'Rs.'),
    `${it.quantity} ${it.unit === 'pkts' ? 'packets' : it.unit}`,
    formatMoney(it.amount),
  ]);
  const totalUnits = summary.totalChaiCups + summary.gathiyaPackets + summary.wafersPackets;

  renderPdfTable(
    doc,
    [
      { header: 'ITEM', width: width * 0.45, align: 'left' },
      { header: 'QUANTITY', width: width * 0.28, align: 'right' },
      { header: 'SPEND', width: width * 0.27, align: 'right' },
    ],
    rows,
    ['TOTAL', `${totalUnits} units*`, formatMoney(summary.grandTotal)]
  );

  doc
    .fillColor('#748197')
    .font('Helvetica')
    .fontSize(7.5)
    .text(
      '*Quantity total combines cups and packets; units are not directly comparable.',
      left,
      doc.y - 6
    );
  doc.moveDown(1);
}

function drawOrderCards(doc, acceptedOrders, showMemberName = false) {
  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  doc
    .fillColor('#142B4A')
    .font('Helvetica-Bold')
    .fontSize(12)
    .text('Accepted order history', left);
  doc
    .fillColor('#748197')
    .font('Helvetica')
    .fontSize(8.5)
    .text(
      'Newest first · Each order is shown as one summary row. Item-level details are grouped beneath it.',
      left,
      doc.y + 2
    );
  doc.moveDown(0.6);

  if (acceptedOrders.length === 0) {
    doc
      .fillColor('#748197')
      .font('Helvetica')
      .fontSize(9.5)
      .text('No accepted orders in this period.');
    doc.moveDown(0.8);
    return;
  }

  for (const o of acceptedOrders) {
    const cardH = 44;
    if (doc.y + cardH > doc.page.height - doc.page.margins.bottom - 50) {
      doc.addPage();
    }
    const y = doc.y;
    doc.roundedRect(left, y, width, cardH, 5).fillAndStroke('#FFFFFF', '#E4EAF2');

    const titleText = `#${String(o.id).padStart(3, '0')}`;
    const datePart = formatPrettyDate(o.order_date);
    const metaText = showMemberName ? `${datePart}  ·  ${o.member_name}` : datePart;

    doc
      .fillColor('#142B4A')
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .text(titleText, left + 12, y + 9, { continued: true })
      .fillColor('#748197')
      .font('Helvetica')
      .fontSize(8.5)
      .text(`   ${metaText}`);

    const parts = [];
    if (Number(o.tea_price) > 0) parts.push(`Rs.${o.tea_price} Chai x 1`);
    if (Number(o.gathiya_qty) > 0) parts.push(`Gathiya x ${o.gathiya_qty}`);
    if (Number(o.wafers_qty) > 0) parts.push(`Wafers x ${o.wafers_qty}`);

    doc
      .fillColor('#385B83')
      .font('Helvetica')
      .fontSize(8.5)
      .text(parts.join('  ·  '), left + 12, y + 24, { width: width - 130 });

    doc
      .fillColor('#142B4A')
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(formatMoney(o.total_amount), left + width - 115, y + 9, {
        width: 103,
        align: 'right',
      });
    doc
      .fillColor('#269B70')
      .font('Helvetica-Bold')
      .fontSize(8)
      .text('Accepted', left + width - 115, y + 25, {
        width: 103,
        align: 'right',
      });

    doc.y = y + cardH + 7;
  }
  doc.moveDown(0.4);
}

function drawTotalBannerAndFooters(doc, totalAmount, footerLabel) {
  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  if (doc.y + 65 > doc.page.height - doc.page.margins.bottom) {
    doc.addPage();
  }
  const y = doc.y;
  const bannerH = 44;
  doc.roundedRect(left, y, width, bannerH, 6).fillAndStroke('#F5F8FC', '#E4EAF2');
  doc
    .fillColor('#748197')
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .text('TOTAL EXPENDITURE FOR THIS PERIOD', left + 14, y + 17);
  doc
    .fillColor('#269B70')
    .font('Helvetica-Bold')
    .fontSize(16)
    .text(formatMoney(totalAmount), left + width - 170, y + 13, {
      width: 156,
      align: 'right',
    });

  doc.y = y + bannerH + 10;
  doc
    .fillColor('#748197')
    .font('Helvetica')
    .fontSize(8)
    .text(
      'This statement includes accepted orders recorded within the selected reporting period. Amounts are shown in Indian Rupees (INR).',
      left,
      doc.y,
      { width }
    );

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const fy = doc.page.height - 28;
    doc
      .fillColor('#748197')
      .font('Helvetica')
      .fontSize(8)
      .text(footerLabel, left, fy, { width: width * 0.7, align: 'left' });
    doc.text(`Page ${i + 1}`, left, fy, { width, align: 'right' });
  }
}

function buildMemberPdfBuffer(analytics) {
  return createPdfBuffer((doc) => {
    drawStatementHeader(doc, {
      reportType: 'MEMBER EXPENSE REPORT',
      subjectLine: `Member: ${analytics.member.name}`,
      range: analytics.range,
    });

    const avgOrder =
      analytics.summary.acceptedOrderCount > 0
        ? analytics.summary.grandTotal / analytics.summary.acceptedOrderCount
        : 0;
    drawKpiRow(doc, [
      { label: 'Total Spent', value: formatMoney(analytics.summary.grandTotal) },
      { label: 'Accepted Orders', value: String(analytics.summary.acceptedOrderCount) },
      { label: 'Average / Order', value: formatMoney(avgOrder) },
    ]);

    drawConsumptionSummary(doc, analytics.itemBreakdown, analytics.summary);
    const accepted = analytics.orders.filter((o) => o.status === 'accepted');
    drawOrderCards(doc, accepted, false);
    drawTotalBannerAndFooters(
      doc,
      analytics.summary.grandTotal,
      'Chai Khata · Member expense statement'
    );
  });
}

function buildGroupPdfBuffer(group) {
  return createPdfBuffer((doc) => {
    const left = doc.page.margins.left;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    drawStatementHeader(doc, {
      reportType: 'GROUP EXPENSE REPORT',
      subjectLine: 'Group: All 6 Members',
      range: group.range,
    });

    const avgOrder =
      group.summary.acceptedOrderCount > 0
        ? group.summary.grandTotal / group.summary.acceptedOrderCount
        : 0;
    drawKpiRow(doc, [
      { label: 'Total Spent', value: formatMoney(group.summary.grandTotal) },
      { label: 'Accepted Orders', value: String(group.summary.acceptedOrderCount) },
      { label: 'Average / Order', value: formatMoney(avgOrder) },
    ]);

    drawConsumptionSummary(doc, group.itemBreakdown, group.summary);

    doc.fillColor('#142B4A').font('Helvetica-Bold').fontSize(12).text('Member-wise summary', left);
    doc.moveDown(0.4);
    renderPdfTable(
      doc,
      [
        { header: 'MEMBER', width: width * 0.5, align: 'left' },
        { header: 'ORDERS', width: width * 0.25, align: 'right' },
        { header: 'SPEND', width: width * 0.25, align: 'right' },
      ],
      group.memberBreakdown.map((m) => [
        m.name,
        m.orderCount,
        formatMoney(m.totalAmount),
      ]),
      ['TOTAL', group.summary.acceptedOrderCount, formatMoney(group.summary.grandTotal)]
    );

    doc
      .fillColor('#142B4A')
      .font('Helvetica-Bold')
      .fontSize(12)
      .text('Accepted order history (Member-wise)', left);
    doc
      .fillColor('#748197')
      .font('Helvetica')
      .fontSize(8.5)
      .text('Grouped alphabetically by member · Newest orders first per member.', left, doc.y + 2);
    doc.moveDown(0.6);

    const membersWithOrders = group.memberBreakdown.filter((m) => m.orderCount > 0);
    if (membersWithOrders.length === 0) {
      doc
        .fillColor('#748197')
        .font('Helvetica')
        .fontSize(9.5)
        .text('No accepted orders in this period.');
      doc.moveDown(0.8);
    } else {
      for (const m of membersWithOrders) {
        const memberOrders = group.acceptedOrders.filter((o) => o.member_id === m.id);
        if (doc.y + 70 > doc.page.height - doc.page.margins.bottom) {
          doc.addPage();
        }
        doc
          .fillColor('#142B4A')
          .font('Helvetica-Bold')
          .fontSize(10.5)
          .text(
            `${m.name}  —  ${m.orderCount} order${m.orderCount === 1 ? '' : 's'}  (${formatMoney(
              m.totalAmount
            )})`,
            left
          );
        doc.moveDown(0.3);
        for (const o of memberOrders) {
          const cardH = 42;
          if (doc.y + cardH > doc.page.height - doc.page.margins.bottom - 45) {
            doc.addPage();
          }
          const y = doc.y;
          doc.roundedRect(left, y, width, cardH, 5).fillAndStroke('#FFFFFF', '#E4EAF2');
          doc
            .fillColor('#142B4A')
            .font('Helvetica-Bold')
            .fontSize(9.5)
            .text(`#${String(o.id).padStart(3, '0')}`, left + 12, y + 8, { continued: true })
            .fillColor('#748197')
            .font('Helvetica')
            .fontSize(8.5)
            .text(`   ${formatPrettyDate(o.order_date)}`);

          const parts = [];
          if (Number(o.tea_price) > 0) parts.push(`Rs.${o.tea_price} Chai x 1`);
          if (Number(o.gathiya_qty) > 0) parts.push(`Gathiya x ${o.gathiya_qty}`);
          if (Number(o.wafers_qty) > 0) parts.push(`Wafers x ${o.wafers_qty}`);

          doc
            .fillColor('#385B83')
            .font('Helvetica')
            .fontSize(8.5)
            .text(parts.join('  ·  '), left + 12, y + 23, { width: width - 130 });

          doc
            .fillColor('#142B4A')
            .font('Helvetica-Bold')
            .fontSize(10)
            .text(formatMoney(o.total_amount), left + width - 115, y + 8, {
              width: 103,
              align: 'right',
            });
          doc
            .fillColor('#269B70')
            .font('Helvetica-Bold')
            .fontSize(8)
            .text('Accepted', left + width - 115, y + 24, {
              width: 103,
              align: 'right',
            });

          doc.y = y + cardH + 6;
        }
        doc.moveDown(0.4);
      }
    }
    drawTotalBannerAndFooters(
      doc,
      group.summary.grandTotal,
      'Chai Khata · Group expense statement'
    );
  });
}

module.exports = {
  buildMemberExcelBuffer,
  buildGroupExcelBuffer,
  buildMemberPdfBuffer,
  buildGroupPdfBuffer,
};
