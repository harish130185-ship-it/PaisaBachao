import { describe, expect, it } from 'vitest';
import { resolveAccountAvatarUrl, resolveAccountDisplayName } from '@/lib/storageRepository';

describe('authenticated account display name resolution', () => {
  it('prefers Google full_name over placeholder profile names like Guest Household', () => {
    expect(
      resolveAccountDisplayName({
        profileName: 'Guest Household',
        fullName: 'Harish Kumar',
        email: 'harish@gmail.com',
      }),
    ).toBe('Harish Kumar');

    expect(
      resolveAccountDisplayName({
        profileName: 'PaisaBachao User',
        name: 'Priya Sharma',
        email: 'priya@gmail.com',
      }),
    ).toBe('Priya Sharma');
  });

  it('keeps a custom saved profile name when present', () => {
    expect(
      resolveAccountDisplayName({
        profileName: 'Harish Ji',
        fullName: 'Harish Kumar',
        email: 'harish@gmail.com',
      }),
    ).toBe('Harish Ji');
  });

  it('falls back to email prefix when metadata names are missing', () => {
    expect(
      resolveAccountDisplayName({
        profileName: '',
        fullName: null,
        name: null,
        email: 'harish130185@gmail.com',
      }),
    ).toBe('harish130185');
  });

  it('resolves avatar URL across profile row and Google metadata', () => {
    expect(
      resolveAccountAvatarUrl({
        profileAvatarUrl: null,
        metadataAvatarUrl: 'https://lh3.googleusercontent.com/avatar',
        metadataPicture: 'https://lh3.googleusercontent.com/picture',
      }),
    ).toBe('https://lh3.googleusercontent.com/avatar');

    expect(
      resolveAccountAvatarUrl({
        profileAvatarUrl: '',
        metadataAvatarUrl: '',
        metadataPicture: 'https://lh3.googleusercontent.com/picture',
      }),
    ).toBe('https://lh3.googleusercontent.com/picture');
  });
});
