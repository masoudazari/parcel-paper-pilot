import { beforeEach, describe, expect, it, vi } from 'vitest';

const { stream } = vi.hoisted(() => ({ stream: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => ({
    inputValidator: (validate: (input: unknown) => unknown) => ({
      handler: (handler: (input: { data: unknown }) => Promise<unknown>) => (input: { data: unknown }) => handler({ data: validate(input.data) }),
    }),
  }),
}));
vi.mock('@lovable.dev/ai-gateway', () => ({ streamChatCompletion: stream, GatewayError: class extends Error {} }));
import { extractParcels, notesText } from '../lib/extract.functions';
import { extractionInputSchema } from '../lib/input-contract';

const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4').toString('base64');
const ok = () => (async function* () { yield { choices: [{ delta: { content: '[]' }, finish_reason: 'stop' }] }; })();
beforeEach(() => vi.resetAllMocks());

describe('notes at the end of the prompt', () => {
  it('puts the typed text after the file as the last content part', async () => {
    stream.mockResolvedValue(ok());
    await extractParcels({ data: { name: 'a.pdf', pdf, notes: '1 1300 2 1500', pageStart: 1, pageEnd: 2, totalPages: 5 } });
    const content = stream.mock.calls[0]?.[0].messages[1].content;
    expect(content.map((part: { type: string }) => part.type)).toEqual(['text', 'file', 'text']);
    expect(content[2].text).toContain('1 1300 2 1500');
    expect(content[2].text).toContain('صفحه‌های 1 تا 2 از مجموع 5');
  });
  it('sends no extra part without notes', async () => {
    stream.mockResolvedValue(ok());
    await extractParcels({ data: { name: 'a.pdf', pdf } });
    expect(stream.mock.calls[0]?.[0].messages[1].content).toHaveLength(2);
  });
  it('omits the range sentence when page counts are unknown', () => {
    const data = { name: 'a.pdf', pdf, notes: 'all sizes 5' };
    expect(notesText(data)).toBe('یادداشت کاربر:\nall sizes 5');
  });
  it('rejects unknown fields and empty notes', () => {
    expect(() => extractionInputSchema.parse({ name: 'a.pdf', pdf, extra: 1 })).toThrow();
    expect(() => extractionInputSchema.parse({ name: 'a.pdf', pdf, notes: '   ' })).toThrow();
  });
});
