#!/usr/bin/env node
// 테스트용 가짜 claude: 인자를 검사하고 stdin을 읽어 --output-format json 모양으로 답한다
const args = process.argv.slice(2);
let input = '';
process.stdin.on('data', (b) => { input += b; });
process.stdin.on('end', () => {
  const need = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence'];
  for (const n of need) if (!args.includes(n)) { console.log(JSON.stringify({ type: 'result', subtype: 'error', is_error: true, result: `missing ${n}` })); return; }
  if (input.includes('FAIL')) process.exit(2);
  const file = input.match(/^file: (.*)$/mu)?.[1] ?? '';
  console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: JSON.stringify({ title: `정리: ${file}`, summary_short: '요약', summary_long: '', doc_type: '강의자료', category: '네트워크', tags: ['러너'], doc_date: null, entities: [] }), usage: { input_tokens: 800, output_tokens: 90, cache_read_input_tokens: 100 }, modelUsage: { 'claude-haiku-x': {} } }));
});
