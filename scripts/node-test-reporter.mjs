const RESULTS = { 'test:pass': 'passed', 'test:fail': 'failed' };

export default async function* nodeTestReporter(events) {
  const tests = [];
  for await (const { type, data } of events) {
    if (!(type in RESULTS) || data.details.type === 'suite') continue;
    const skipped = data.skip !== undefined || data.todo !== undefined;
    tests.push({
      file: data.file,
      line: data.line,
      title: data.name,
      result: skipped ? 'skipped' : RESULTS[type],
    });
  }
  yield JSON.stringify(tests);
}
