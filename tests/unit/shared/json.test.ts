import { parseJson } from '../../../src/shared/json.ts';

describe('parseJson', () => {
  it('parses objects, arrays, and strings', () => {
    expect(parseJson(' {"a":[1]} ')).toEqual({ ok: true, value: { a: [1] } });
    expect(parseJson('[1,2]')).toEqual({ ok: true, value: [1, 2] });
    expect(parseJson('"s"')).toEqual({ ok: true, value: 's' });
  });

  it('leaves other text alone', () => {
    expect(parseJson('')).toEqual({ ok: false });
    expect(parseJson('42')).toEqual({ ok: false });
    expect(parseJson('<html>')).toEqual({ ok: false });
    expect(parseJson('{broken')).toEqual({ ok: false });
  });
});
