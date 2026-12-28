import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prepareSupportScreenshot, releaseSupportScreenshot } from './support-screenshot';
const mocks = vi.hoisted(() => ({ manipulate: vi.fn(), remove: vi.fn(), bytes: vi.fn(), sizes: new Map<string,number>() }));
vi.mock('expo-image-manipulator', () => ({ manipulateAsync:mocks.manipulate, SaveFormat:{JPEG:'jpeg'} }));
vi.mock('expo-file-system', () => ({
  File: class {
    constructor(readonly uri:string) {}
    get size() { return mocks.sizes.get(this.uri) ?? 0; }
    bytes() { return mocks.bytes(this.uri); }
    delete() { mocks.remove(this.uri); }
  },
}));
describe('mobile support screenshot normalization', () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.sizes.clear(); });
  it('uses bounded JPEG output, deletes oversize intermediate and never deletes the selected source', async () => {
    mocks.manipulate.mockResolvedValueOnce({uri:'file:temp-large'}).mockResolvedValueOnce({uri:'file:temp-small'});
    mocks.sizes.set('file:temp-large',530000); mocks.sizes.set('file:temp-small',100000);
    mocks.bytes.mockResolvedValue(new Uint8Array([1,2]));
    const shot = await prepareSupportScreenshot({uri:'file:original',width:3200,height:1600,fileSize:2000000,mimeType:'image/png'});
    expect(mocks.manipulate).toHaveBeenCalledWith('file:original',[{resize:{width:1600,height:800}}],{format:'jpeg',compress:.86});
    expect(shot.preview).toBe('file:temp-small');
    expect(shot.part.type).toBe('image/jpeg');
    expect(await shot.part.bytes()).toEqual(new Uint8Array([1,2]));
    expect(mocks.remove).toHaveBeenCalledWith('file:temp-large');
    releaseSupportScreenshot(shot);
    expect(mocks.remove).toHaveBeenCalledWith('file:temp-small');
    expect(mocks.remove).not.toHaveBeenCalledWith('file:original');
  });
  it('rejects oversized inputs before decoding', async () => {
    await expect(prepareSupportScreenshot({uri:'file:original',width:100,height:100,fileSize:21*1024*1024,mimeType:'image/png'})).rejects.toThrow();
    expect(mocks.manipulate).not.toHaveBeenCalled();
  });
});
