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

function createPdfBuffer(drawFn) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: 'A4' });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    drawFn(doc);
    doc.end();
  });
}

function buildMemberPdfBuffer(analytics) {
  return createPdfBuffer((doc) => {
    doc.fillColor('#142B4A').font('Helvetica-Bold').fontSize(18).text('Chai Khata');
    doc
      .fillColor('#385B83')
      .font('Helvetica')
      .fontSize(11)
      .text(`Member Expense Report — ${analytics.member.name}`);
    doc
      .fillColor('#748197')
      .fontSize(9)
      .text(
        `Range: ${analytics.range.label} (${analytics.range.startDate} to ${analytics.range.endDate})   |   Generated: ${getTodayDate()}`
      );
    doc.moveDown(0.8);

    doc
      .fillColor('#17263B')
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(
        `Accepted Orders: ${analytics.summary.acceptedOrderCount}   |   Total Chai: ${analytics.summary.totalChaiCups} cups   |   Gathiya: ${analytics.summary.gathiyaPackets} pkts   |   Wafers: ${analytics.summary.wafersPackets} pkts   |   Total Spent: Rs.${analytics.summary.grandTotal}`
      );
    doc.moveDown(0.8);

    doc.fillColor('#142B4A').font('Helvetica-Bold').fontSize(12).text('Item-wise Summary');
    doc.moveDown(0.3);
    renderPdfTable(
      doc,
      [
        { header: 'Item', width: 220, align: 'left' },
        { header: 'Quantity', width: 145, align: 'right' },
        { header: 'Amount', width: 150, align: 'right' },
      ],
      analytics.itemBreakdown.map((it) => [
        it.label.replace('₹', 'Rs.'),
        `${it.quantity} ${it.unit}`,
        `Rs.${it.amount}`,
      ]),
      ['Total', '', `Rs.${analytics.summary.grandTotal}`]
    );

    doc.fillColor('#142B4A').font('Helvetica-Bold').fontSize(12).text('Accepted Order Details');
    doc.moveDown(0.3);
    const accepted = analytics.orders.filter((o) => o.status === 'accepted');
    const detailRows = [];
    for (const o of accepted) {
      for (const line of expandOrderItems(o)) {
        detailRows.push([
          o.order_date,
          `#${String(o.id).padStart(3, '0')}`,
          line.item,
          line.quantity,
          `Rs.${line.amount}`,
        ]);
      }
    }
    if (detailRows.length === 0) {
      doc.fillColor('#748197').font('Helvetica').fontSize(10).text('No accepted orders in this period.');
    } else {
      renderPdfTable(
        doc,
        [
          { header: 'Date', width: 95, align: 'left' },
          { header: 'Order ID', width: 75, align: 'left' },
          { header: 'Item', width: 165, align: 'left' },
          { header: 'Quantity', width: 80, align: 'right' },
          { header: 'Amount', width: 100, align: 'right' },
        ],
        detailRows,
        ['Total', `${accepted.length} orders`, '', '', `Rs.${analytics.summary.grandTotal}`]
      );
    }
  });
}

function buildGroupPdfBuffer(group) {
  return createPdfBuffer((doc) => {
    doc.fillColor('#142B4A').font('Helvetica-Bold').fontSize(18).text('Chai Khata');
    doc
      .fillColor('#385B83')
      .font('Helvetica')
      .fontSize(11)
      .text('Combined Group Analytics Report');
    doc
      .fillColor('#748197')
      .fontSize(9)
      .text(
        `Range: ${group.range.label} (${group.range.startDate} to ${group.range.endDate})   |   Generated: ${getTodayDate()}   |   Accepted Orders: ${group.summary.acceptedOrderCount}`
      );
    doc.moveDown(0.8);

    doc.fillColor('#142B4A').font('Helvetica-Bold').fontSize(12).text('1. Overall Summary');
    doc.moveDown(0.3);
    renderPdfTable(
      doc,
      [
        { header: 'Item', width: 220, align: 'left' },
        { header: 'Total Quantity', width: 145, align: 'right' },
        { header: 'Total Amount', width: 150, align: 'right' },
      ],
      group.itemBreakdown.map((it) => [
        it.label.replace('₹', 'Rs.'),
        `${it.quantity} ${it.unit}`,
        `Rs.${it.amount}`,
      ]),
      ['Grand Total', `${group.summary.totalChaiCups} chai`, `Rs.${group.summary.grandTotal}`]
    );

    doc.fillColor('#142B4A').font('Helvetica-Bold').fontSize(12).text('2. Member-wise Summary');
    doc.moveDown(0.3);
    renderPdfTable(
      doc,
      [
        { header: 'Member', width: 175, align: 'left' },
        { header: 'Orders', width: 90, align: 'right' },
        { header: 'Chai Cups', width: 100, align: 'right' },
        { header: 'Total Amount', width: 150, align: 'right' },
      ],
      group.memberBreakdown.map((m) => [
        m.name,
        m.orderCount,
        m.teaCups,
        `Rs.${m.totalAmount}`,
      ]),
      ['Total', group.summary.acceptedOrderCount, group.summary.totalChaiCups, `Rs.${group.summary.grandTotal}`]
    );

    doc.fillColor('#142B4A').font('Helvetica-Bold').fontSize(12).text('3. Complete Order Details');
    doc.moveDown(0.3);
    if (group.acceptedOrders.length === 0) {
      doc.fillColor('#748197').font('Helvetica').fontSize(10).text('No accepted orders in this period.');
    } else {
      renderPdfTable(
        doc,
        [
          { header: 'Date', width: 85, align: 'left' },
          { header: 'Order', width: 60, align: 'left' },
          { header: 'Member', width: 100, align: 'left' },
          { header: 'Tea', width: 70, align: 'right' },
          { header: 'Gathiya', width: 65, align: 'right' },
          { header: 'Wafers', width: 60, align: 'right' },
          { header: 'Amount', width: 75, align: 'right' },
        ],
        group.acceptedOrders.map((o) => [
          o.order_date,
          `#${String(o.id).padStart(3, '0')}`,
          o.member_name,
          Number(o.tea_price) > 0 ? `Rs.${o.tea_price}` : '-',
          o.gathiya_qty,
          o.wafers_qty,
          `Rs.${o.total_amount}`,
        ]),
        ['Grand Total', `${group.acceptedOrders.length}`, '', '', group.summary.gathiyaPackets, group.summary.wafersPackets, `Rs.${group.summary.grandTotal}`]
      );
    }
  });
}

module.exports = {
  buildMemberExcelBuffer,
  buildGroupExcelBuffer,
  buildMemberPdfBuffer,
  buildGroupPdfBuffer,
};
