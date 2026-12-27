function extractIdempotencyKey(req) {
  const headerKey = req.headers['idempotency-key'];
  const bodyKey = req.body?.idempotency_key;
  const raw = typeof headerKey === 'string' ? headerKey : typeof bodyKey === 'string' ? bodyKey : '';
  const clean = raw.trim();
  return clean && clean.length <= 128 ? clean : null;
}

async function getIdempotentResponse(executor, { familyId, memberId, endpoint, key }) {
  if (!key) return null;
  const row = await executor.get(
    `SELECT response_status, response_body
     FROM idempotency_keys
     WHERE family_id = ? AND member_id = ? AND endpoint = ? AND idempotency_key = ?`,
    [familyId, memberId, endpoint, key]
  );
  if (!row) return null;
  return {
    status: Number(row.response_status),
    body: JSON.parse(row.response_body),
  };
}

async function saveIdempotentResponse(
  executor,
  { familyId, memberId, endpoint, key, status, body }
) {
  if (!key) return;
  const sql =
    executor.type === 'postgres'
      ? `INSERT INTO idempotency_keys (family_id, member_id, idempotency_key, endpoint, response_status, response_body)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (family_id, member_id, endpoint, idempotency_key) DO NOTHING`
      : `INSERT OR IGNORE INTO idempotency_keys (family_id, member_id, idempotency_key, endpoint, response_status, response_body)
         VALUES (?, ?, ?, ?, ?, ?)`;

  await executor.run(sql, [
    familyId,
    memberId,
    key,
    endpoint,
    status,
    JSON.stringify(body),
  ]);
}

module.exports = {
  extractIdempotencyKey,
  getIdempotentResponse,
  saveIdempotentResponse,
};
