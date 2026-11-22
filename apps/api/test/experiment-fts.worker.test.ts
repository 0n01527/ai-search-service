import { env } from 'cloudflare:workers';

/** Day 3 실험 ①: D1 FTS5 trigram으로 한국어 검색이 되는가, 문서 1건당 쓰기 행 수는 몇인가 */
const db = (env as unknown as { DB: D1Database }).DB;

const chunks = [
  'UDP는 데이터의 경계가 존재하므로 sendto 3번 호출은 recvfrom 3번으로 받아야 한다.',
  'pipe 함수는 파일 디스크립터 두 개를 만들어 하나는 읽기, 하나는 쓰기에 쓴다.',
  '블랙프라이데이에 자사 제품을 사지 말라는 전면 광고를 실었다.',
];

describe('실험: FTS5 trigram', () => {
  beforeAll(async () => {
    await db.exec("CREATE TABLE IF NOT EXISTS c (id INTEGER PRIMARY KEY, text TEXT)");
    await db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS c_fts USING fts5(text, content='c', content_rowid='id', tokenize='trigram')");
  });

  it('조각 하나를 넣을 때 쓰는 행 수를 잰다', async () => {
    const r1 = await db.prepare('INSERT INTO c (text) VALUES (?)').bind(chunks[0]).run();
    const r2 = await db.prepare('INSERT INTO c_fts (rowid, text) VALUES (?, ?)').bind(r1.meta.last_row_id, chunks[0]).run();
    console.log(`[실험] 조각 1개: 본문 ${r1.meta.rows_written}행 + FTS ${r2.meta.rows_written}행`);
    for (const t of chunks.slice(1)) {
      const r = await db.prepare('INSERT INTO c (text) VALUES (?)').bind(t).run();
      await db.prepare('INSERT INTO c_fts (rowid, text) VALUES (?, ?)').bind(r.meta.last_row_id, t).run();
    }
    expect(r2.meta.rows_written).toBeGreaterThan(0);
  });

  it('3글자 이상 한국어는 MATCH로 찾는다', async () => {
    const { results } = await db.prepare("SELECT rowid FROM c_fts WHERE c_fts MATCH ?").bind('"디스크립터"').all();
    expect(results).toHaveLength(1);
  });

  it('2글자는 trigram MATCH로 못 찾아 LIKE 보완이 필요하다', async () => {
    const m = await db.prepare("SELECT rowid FROM c_fts WHERE c_fts MATCH ?").bind('"경계"').all();
    const l = await db.prepare("SELECT rowid FROM c_fts WHERE text LIKE ?").bind('%경계%').all();
    console.log(`[실험] '경계' MATCH ${m.results.length}건, LIKE ${l.results.length}건`);
    expect(m.results).toHaveLength(0);
    expect(l.results).toHaveLength(1);
  });
});
