import { Platform } from 'react-native';

const BASE = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8787';

let authToken: string | null = null;

export function setToken(t: string | null) {
  authToken = t;
}

// The server refuses a photo over 3 MB. The phone app shrinks photos while the
// picker runs. The browser has no such setting, so do it here before the upload:
// cut the long side to 1600 pixels, then lower the JPEG quality until it fits.
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const MAX_PHOTO_SIDE = 1600;

async function shrinkPhotoInBrowser(uri: string): Promise<Blob> {
  const original = await (await fetch(uri)).blob();
  if (original.size <= MAX_PHOTO_BYTES) return original;

  // The browser is the only place with a canvas. On a phone this is absent.
  const doc: any = (globalThis as any).document;
  if (!doc || typeof doc.createElement !== 'function') return original;

  const objectUrl = URL.createObjectURL(original);
  try {
    const img = doc.createElement('img');
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('image_load_failed'));
      img.src = objectUrl;
    });
    const widest = Math.max(img.naturalWidth, img.naturalHeight);
    if (!widest) return original;

    const scale = Math.min(1, MAX_PHOTO_SIDE / widest);
    const canvas = doc.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return original;
    // A JPEG has no clear pixels. White matches the card behind the photo.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    for (const quality of [0.8, 0.6, 0.45, 0.3]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b: Blob | null) => resolve(b), 'image/jpeg', quality)
      );
      if (blob && blob.size <= MAX_PHOTO_BYTES) return blob;
    }

    // Still too big: halve the picture and use the lowest quality.
    const half = doc.createElement('canvas');
    half.width = Math.max(1, Math.round(canvas.width / 2));
    half.height = Math.max(1, Math.round(canvas.height / 2));
    const halfCtx = half.getContext('2d');
    if (halfCtx) {
      halfCtx.fillStyle = '#ffffff';
      halfCtx.fillRect(0, 0, half.width, half.height);
      halfCtx.drawImage(canvas, 0, 0, half.width, half.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        half.toBlob((b: Blob | null) => resolve(b), 'image/jpeg', 0.5)
      );
      if (blob && blob.size <= MAX_PHOTO_BYTES) return blob;
    }

    return original;
  } catch {
    return original;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export class ApiError extends Error {
  constructor(
    public code: string,
    public status: number
  ) {
    super(code);
  }
}

async function req<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = (data as { error?: string }).error ?? 'unknown';
    throw new ApiError(code, res.status);
  }
  return data as T;
}

export type SessionUser = {
  id: string;
  name: string | null;
  branch: string | null;
  semester: number | null;
  hostelBlock: string | null;
  phone: string | null;
  ratingAvg: number;
  ratingCount: number;
  lateReturns?: number;
  email?: string;
};

export type Listing = {
  id: string;
  owner: {
    id: string;
    name: string;
    branch: string | null;
    semester: number | null;
    ratingAvg: number;
    ratingCount: number;
  };
  kind: 'book' | 'notes';
  category: 'academic' | 'novel' | 'notes';
  title: string;
  author: string | null;
  edition: string | null;
  description: string | null;
  courseCode: string | null;
  branches: string[];
  semesters: number[];
  mode: 'sell' | 'lend' | 'both';
  price: number;
  deposit: number | null;
  lendDays: number | null;
  condition: 'new' | 'like_new' | 'good' | 'worn';
  highlightDensity: 'clean' | 'light' | 'heavy' | null;
  photos: string[];
  status: string;
  viewCount: number;
  createdAt: number;
};

export type BlockedStudent = { id: string; name: string; blockedAt: number };

export type ReportInput = {
  targetType: 'listing' | 'user';
  targetId: string;
  reason: 'spam' | 'wrong_details' | 'offensive' | 'scam' | 'other';
  note?: string;
};

export type Branch = { code: string; label: string };

export type ListingInput = {
  kind: 'book' | 'notes';
  category: 'academic' | 'novel' | 'notes';
  title: string;
  author?: string;
  edition?: string;
  description?: string;
  courseCode?: string;
  branches: string[];
  semesters: number[];
  mode: 'sell' | 'lend' | 'both';
  price: number;
  deposit?: number;
  lendDays?: number;
  condition: 'new' | 'like_new' | 'good' | 'worn';
  highlightDensity?: 'clean' | 'light' | 'heavy';
  photos: string[];
};

export type ExchangeStatus =
  | 'requested'
  | 'accepted'
  | 'declined'
  | 'cancelled'
  | 'completed'
  | 'returned'
  | 'expired';

export type Exchange = {
  id: string;
  type: 'buy' | 'lend';
  status: ExchangeStatus;
  note: string | null;
  role: 'owner' | 'initiator';
  listing: { id: string; title: string; photos: string[]; price: number; mode: string; status: string };
  partner: { id: string; name: string };
  qrToken: string | null;
  handoffCode: string | null;
  qrExpiresAt: number | null;
  depositAmount: number | null;
  dueAt: number | null;
  completedAt: number | null;
  returnMarkedAt: number | null;
  returnedAt: number | null;
  lateReturn: boolean;
  createdAt: number;
  updatedAt: number;
  myRating: number | null;
};

export type AppNotification = {
  id: string;
  type: string;
  title: string;
  body: string;
  data: { exchangeId?: string; listingId?: string };
  readAt: number | null;
  createdAt: number;
};

export type Wishlist = {
  id: string;
  query: string;
  maxPrice: number | null;
  branches: string[];
  semesters: number[];
  createdAt: number;
};

export type WishlistInput = {
  query?: string;
  maxPrice?: number;
  branches?: string[];
  semesters?: number[];
};

// One ask on the wanted board.
export type WantedPost = {
  id: string;
  kind: 'book' | 'notes';
  title: string;
  author: string | null;
  courseCode: string | null;
  maxPrice: number | null;
  note: string | null;
  branches: string[];
  semesters: number[];
  status: 'open' | 'found' | 'closed';
  createdAt: number;
  closedAt: number | null;
  owner: {
    id: string;
    name: string;
    branch: string | null;
    semester: number | null;
    ratingAvg: number;
    ratingCount: number;
  };
  offers: number;
  myOffer: boolean;
  mine: boolean;
};

export type WantedInput = {
  kind: 'book' | 'notes';
  title: string;
  author?: string;
  courseCode?: string;
  maxPrice?: number;
  note?: string;
  branches?: string[];
  semesters?: number[];
};

// One loan in the lending record.
export type LoanRecord = {
  id: string;
  role: 'lender' | 'borrower';
  status: ExchangeStatus;
  title: string;
  listingId: string;
  photos: string[];
  partner: string;
  dueAt: number | null;
  completedAt: number | null;
  returnMarkedAt: number | null;
  returnedAt: number | null;
  daysLate: number;
  onTime: boolean;
  overdue: boolean;
  starsGiven: number | null;
  createdAt: number;
};

export type RecordStats = {
  lent: number;
  borrowed: number;
  active: number;
  overdue: number;
  returnedOnTime: number;
  returnedLate: number;
  lateDays: number;
  finished: number;
  onTimeRate: number | null;
};

// One course bank: every past paper and note for one course code.
export type CourseBank = {
  id: string;
  code: string;
  name: string;
  branch: string | null;
  semester: number | null;
  createdAt: number;
  lastFileAt: number | null;
  files: number;
  pyqs: number;
  createdBy: { id: string; name: string };
  mine: boolean;
};

// One file inside a bank.
export type BankFile = {
  id: string;
  title: string;
  kind: 'pyq' | 'notes' | 'other';
  examType: 'mid' | 'end' | 'other' | null;
  year: number | null;
  mime: string;
  bytes: number;
  reports: number;
  hidden: boolean;
  createdAt: number;
  uploader: { id: string; name: string };
  mine: boolean;
  canDelete: boolean;
  url: string;
};

// A file chosen in the phone app or the browser, ready to send.
export type PickedFile = { uri: string; name: string; type: string; blob?: Blob };

export const api = {
  requestOtp: (email: string) =>
    req<{ ok: boolean; devOtp?: string; expiresIn: number }>('/auth/request-otp', {
      method: 'POST',
      body: { email },
    }),
  verifyOtp: (email: string, code: string) =>
    req<{ token: string; user: SessionUser; needsProfile: boolean }>('/auth/verify-otp', {
      method: 'POST',
      body: { email, code },
    }),
  me: () => req<{ user: SessionUser }>('/api/me'),
  updateProfile: (body: {
    name: string;
    branch: string;
    semester: number;
    phone?: string;
    hostelBlock?: string;
  }) => req<{ user: SessionUser }>('/api/me', { method: 'PUT', body }),
  config: () => req<{ branches: Branch[]; semesters: number[] }>('/config'),
  listings: (params: Record<string, string>) => {
    const qs = new URLSearchParams(params).toString();
    return req<{ listings: Listing[] }>(`/api/listings${qs ? `?${qs}` : ''}`);
  },
  listing: (id: string) => req<{ listing: Listing }>(`/api/listings/${id}`),
  createListing: (body: ListingInput) =>
    req<{ listing: Listing }>('/api/listings', { method: 'POST', body }),
  myListings: () => req<{ listings: Listing[] }>('/api/listings?mine=1'),
  updateListing: (id: string, patch: Record<string, unknown>) =>
    req<{ ok: boolean }>(`/api/listings/${id}`, { method: 'PATCH', body: patch }),
  deleteListing: (id: string) =>
    req<{ ok: boolean }>(`/api/listings/${id}`, { method: 'DELETE' }),
  exchanges: () => req<{ incoming: Exchange[]; outgoing: Exchange[] }>('/api/exchanges'),
  exchange: (id: string) => req<{ exchange: Exchange }>(`/api/exchanges/${id}`),
  requestExchange: (body: { listingId: string; type: 'buy' | 'lend'; note?: string }) =>
    req<{ exchange: Exchange }>('/api/exchanges', { method: 'POST', body }),
  acceptExchange: (id: string) =>
    req<{ exchange: Exchange }>(`/api/exchanges/${id}/accept`, { method: 'POST', body: {} }),
  refreshExchange: (id: string) =>
    req<{ exchange: Exchange }>(`/api/exchanges/${id}/refresh`, { method: 'POST', body: {} }),
  declineExchange: (id: string) =>
    req<{ ok: boolean }>(`/api/exchanges/${id}/decline`, { method: 'POST', body: {} }),
  cancelExchange: (id: string) =>
    req<{ ok: boolean }>(`/api/exchanges/${id}/cancel`, { method: 'POST', body: {} }),
  completeExchange: (id: string, token: string) =>
    req<{ ok: boolean }>(`/api/exchanges/${id}/complete`, { method: 'POST', body: { token } }),
  markReturned: (id: string) =>
    req<{ exchange: Exchange }>(`/api/exchanges/${id}/return-mark`, { method: 'POST', body: {} }),
  confirmReturn: (id: string) =>
    req<{ exchange: Exchange }>(`/api/exchanges/${id}/return`, { method: 'POST', body: {} }),
  relistExchange: (id: string) =>
    req<{ exchange: Exchange }>(`/api/exchanges/${id}/relist`, { method: 'POST', body: {} }),
  notifications: () => req<{ notifications: AppNotification[]; unread: number }>('/api/notifications'),
  unreadCount: () => req<{ unread: number }>('/api/notifications/unread'),
  markNotificationRead: (id: string) =>
    req<{ ok: boolean }>(`/api/notifications/${id}/read`, { method: 'POST', body: {} }),
  markAllNotificationsRead: () =>
    req<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST', body: {} }),
  wishlists: () => req<{ wishlists: Wishlist[] }>('/api/wishlists'),
  addWishlist: (body: WishlistInput) =>
    req<{ wishlist: Wishlist; existing: boolean }>('/api/wishlists', { method: 'POST', body }),
  deleteWishlist: (id: string) =>
    req<{ ok: boolean }>(`/api/wishlists/${id}`, { method: 'DELETE' }),
  wanted: (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params).toString();
    return req<{ wanted: WantedPost[] }>(`/api/wanted${qs ? `?${qs}` : ''}`);
  },
  createWanted: (body: WantedInput) =>
    req<{ wanted: WantedPost }>('/api/wanted', { method: 'POST', body }),
  offerWanted: (id: string, note?: string) =>
    req<{ ok: boolean }>(`/api/wanted/${id}/offer`, { method: 'POST', body: { note } }),
  closeWanted: (id: string, status: 'found' | 'closed') =>
    req<{ ok: boolean }>(`/api/wanted/${id}/close`, { method: 'POST', body: { status } }),
  deleteWanted: (id: string) =>
    req<{ ok: boolean }>(`/api/wanted/${id}`, { method: 'DELETE' }),
  record: () => req<{ stats: RecordStats; loans: LoanRecord[] }>('/api/record'),
  banks: (q?: string) =>
    req<{ banks: CourseBank[] }>(`/api/banks${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  bank: (id: string) => req<{ bank: CourseBank; files: BankFile[] }>(`/api/banks/${id}`),
  createBank: (body: { name: string; code: string }) =>
    req<{ bank: CourseBank }>('/api/banks', { method: 'POST', body }),
  deleteBankFile: (id: string) =>
    req<{ ok: boolean }>(`/api/banks/files/${id}`, { method: 'DELETE' }),
  reportBankFile: (id: string) =>
    req<{ ok: boolean }>(`/api/banks/files/${id}/report`, { method: 'POST', body: {} }),
  uploadBankFile: async (
    bankId: string,
    file: PickedFile,
    meta: { title: string; kind: string; examType?: string; year?: number }
  ): Promise<{ file: BankFile }> => {
    const form = new FormData();
    form.append('title', meta.title);
    form.append('kind', meta.kind);
    if (meta.examType) form.append('examType', meta.examType);
    if (meta.year) form.append('year', String(meta.year));
    if (file.blob) form.append('file', file.blob, file.name);
    else form.append('file', { uri: file.uri, name: file.name, type: file.type } as unknown as Blob);
    const res = await fetch(`${BASE}/api/banks/${bankId}/files`, {
      method: 'POST',
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
      body: form,
    });
    const data: unknown = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ApiError((data as { error?: string }).error ?? 'upload_failed', res.status);
    }
    return data as { file: BankFile };
  },
  report: (body: ReportInput) => req<{ ok: boolean }>('/api/reports', { method: 'POST', body }),
  blocks: () => req<{ blocks: BlockedStudent[] }>('/api/blocks'),
  blockUser: (id: string) =>
    req<{ ok: boolean }>(`/api/blocks/${id}`, { method: 'POST', body: {} }),
  unblockUser: (id: string) => req<{ ok: boolean }>(`/api/blocks/${id}`, { method: 'DELETE' }),
  logoutAll: () => req<{ ok: boolean; token: string }>('/api/me/logout-all', { method: 'POST', body: {} }),
  deleteAccount: () => req<{ ok: boolean }>('/api/me/account', { method: 'DELETE' }),
  rateExchange: (id: string, stars: number, comment?: string) =>    req<{ ok: boolean; ratingAvg: number; ratingCount: number }>(`/api/exchanges/${id}/rate`, {
      method: 'POST',
      body: { stars, comment },
    }),
  uploadPhoto: async (uri: string, mime = 'image/jpeg'): Promise<{ url: string }> => {
    const form = new FormData();
    if (Platform.OS === 'web') {
      const blob = await shrinkPhotoInBrowser(uri);
      form.append('file', blob, 'photo.jpg');
    } else {
      const name = mime === 'image/png' ? 'photo.png' : 'photo.jpg';
      form.append('file', { uri, name, type: mime } as unknown as Blob);
    }
    const res = await fetch(`${BASE}/api/photos`, {
      method: 'POST',
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
      body: form,
    });
    const data: unknown = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ApiError((data as { error?: string }).error ?? 'upload_failed', res.status);
    }
    return data as { url: string };
  },
};

export function errorText(e: unknown): string {
  if (!(e instanceof ApiError)) return 'Something went wrong — check your connection';
  switch (e.code) {
    case 'not_college_email':
      return 'Use your college email (@snuchennai.edu.in)';
    case 'bad_code':
      return 'Wrong or expired code — try again';
    case 'too_many_requests':
      return 'Too many attempts — wait a minute';
    case 'too_many_attempts':
      return 'Too many wrong codes. Ask for a new code.';
    case 'payload_too_large':
      return 'That is too much data to send.';
    case 'server_error':
      return 'The server had a problem. Try again.';
    case 'email_failed':
      return 'Could not send the email — try again';
    case 'file_too_large':
      return 'That file is too big. A photo is up to 3 MB and a course file up to 10 MB.';
    case 'bank_exists':
      return 'That course code already has a bank. Open it and add your file.';
    case 'invalid_bank':
      return 'Add the course name and a code with letters or numbers.';
    case 'bank_limit':
      return 'You opened 10 banks. Add files to one of them instead.';
    case 'invalid_file':
      return 'Add a title of at least 2 letters.';
    case 'own_file':
      return 'This file is yours.';
    case 'storage_full':
      return 'You reached your storage limit. Delete a file or an old listing first.';
    case 'wishlist_limit':
      return 'You saved 10 searches already. Delete one to add another.';
    case 'unsupported_type':
      return 'Use a PDF, JPG, PNG or WebP file.';
    case 'invalid_listing':
      return 'Some details are missing. Check the form and try again.';
    case 'invalid_photos':
      return 'Photos must come from Rebound. Upload them again.';
    case 'own_listing':
      return 'This is your own listing.';
    case 'already_requested':
      return 'You already have an open request for this.';
    case 'not_for_sale':
      return 'This one is for lending only.';
    case 'not_for_lend':
      return 'This one is for sale only.';
    case 'wrong_status':
      return 'This request already changed. Pull to refresh.';
    case 'invalid_code':
      return 'That code is not right. Show the QR again.';
    case 'code_expired':
      return 'That QR code expired. Ask for a new one.';
    case 'not_completed':
      return 'Finish the handoff first.';
    case 'already_rated':
      return 'You already rated this exchange.';
    case 'not_a_loan':
      return 'This is a sale, not a loan.';
    case 'already_returned':
      return 'You already marked it returned.';
    case 'book_not_back':
      return 'Confirm that the book is back first.';
    case 'listing_busy':
      return 'Someone has an open request on this listing.';
    case 'invalid_wishlist':
      return 'Add a word, a price or a filter first.';
    case 'wanted_limit':
      return 'You have 10 open asks. Close one to add another.';
    case 'already_offered':
      return 'You already said you have this.';
    case 'own_wanted':
      return 'This is your own ask.';
    case 'wanted_closed':
      return 'This ask is closed.';
    case 'invalid_wanted':
      return 'Add a title of at least 2 letters.';
    case 'invalid_offer':
      return 'That note is too long.';
    case 'forbidden':
      return 'You cannot do that.';
    case 'session_ended':
      return 'You signed out everywhere. Sign in again.';
    case 'suspended':
      return 'This account is paused. Contact the Rebound team.';
    case 'too_early':
      return 'You can close this only after it is overdue.';
    case 'own_account':
      return 'You cannot block yourself.';
    case 'already_reported':
      return 'You already reported this. We have it.';
    case 'invalid_report':
      return 'Pick a reason for the report.';
    case 'not_found':
      return 'This is no longer available.';
    default:
      return `Error (${e.code})`;
  }
}
