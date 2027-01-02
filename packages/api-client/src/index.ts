import axios, { AxiosInstance, AxiosRequestConfig } from "axios";

export interface ApiClientOptions {
  baseURL?: string;
  timeout?: number;
  headers?: Record<string, string>;
}

export class ApiClient {
  private instance: AxiosInstance;

  constructor(options: ApiClientOptions = {}) {
    // Browser: same-origin path. Server-side callers pass an absolute URL.
    const resolvedBaseUrl =
      options.baseURL ??
      (typeof window === "undefined"
        ? `${process.env.API_INTERNAL_URL || "http://localhost:4000"}/api/v1`
        : "/api/v1");

    this.instance = axios.create({
      baseURL: resolvedBaseUrl,
      timeout: options.timeout || 10000,
      withCredentials: true,
      headers: {
        "Content-Type": "application/json",
        ...options.headers,
      },
    });

    // Request interceptor to dynamically inject request tracking IDs
    this.instance.interceptors.request.use(
      (config) => {
        // If we are in the server environment (e.g. Next.js SSR), we can forward trace headers if they exist
        if (typeof window === "undefined") {
          // Server-side trace context can be fetched or generated if needed
        }
        return config;
      },
      (error) => Promise.reject(error),
    );

    // Response interceptor for unified error parsing
    this.instance.interceptors.response.use(
      (response) => response,
      (error) => {
        let rawMessage = error.response?.data?.message;
        // The sign-in check's own wording means nothing to people: say what happened
        if (
          error.response?.status === 401 &&
          (rawMessage === "Authentication required" || rawMessage === "Session invalid or expired")
        ) {
          rawMessage = "You've been signed out. Sign in again, then try once more.";
        }
        const parsedError = {
          message:
            (Array.isArray(rawMessage) ? rawMessage[0] : rawMessage) ||
            (error.response?.status === 429 ? "Too many requests. Please wait a moment and try again." : null) ||
            error.message ||
            "An unexpected error occurred",
          status: error.response?.status || 500,
          code: error.response?.data?.code || "INTERNAL_ERROR",
          details: error.response?.data?.details || null,
        };
        return Promise.reject(parsedError);
      },
    );
  }

  public async get<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
    const response = await this.instance.get<T>(url, config);
    return response.data;
  }

  public async post<T>(
    url: string,
    data?: unknown,
    config?: AxiosRequestConfig,
  ): Promise<T> {
    const response = await this.instance.post<T>(url, data, config);
    return response.data;
  }

  public async put<T>(
    url: string,
    data?: unknown,
    config?: AxiosRequestConfig,
  ): Promise<T> {
    const response = await this.instance.put<T>(url, data, config);
    return response.data;
  }

  public async patch<T>(
    url: string,
    data?: unknown,
    config?: AxiosRequestConfig,
  ): Promise<T> {
    const response = await this.instance.patch<T>(url, data, config);
    return response.data;
  }

  public async delete<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
    const response = await this.instance.delete<T>(url, config);
    return response.data;
  }

  // Health and readiness endpoints access
  public async getHealth(): Promise<{ status: string; timestamp: string }> {
    return this.get<{ status: string; timestamp: string }>("/health");
  }

  public async getReadiness(): Promise<{
    status: string;
    services: Record<string, string>;
  }> {
    return this.get<{ status: string; services: Record<string, string> }>(
      "/readiness",
    );
  }

  // Live Session API
  public liveSessions = {
    /** Boost someone else's waiting song: tiers it can move to, and the cost */
    /** Host: links to listen to one song from their queue or history, even after the live ended */
    /** Live chat (lives the host streams on TheQueue) */
    getChat: (id: string) => this.get<import("@platform/types").LiveChatState>(`/live-sessions/${id}/chat`),
    sendChat: (id: string, text: string) =>
      this.post<import("@platform/types").LiveChatMessage>(`/live-sessions/${id}/chat`, { text }),
    deleteChat: (id: string, messageId: string) =>
      this.delete<{ success: boolean }>(`/live-sessions/${id}/chat/${encodeURIComponent(messageId)}`),
    timeoutChat: (id: string, userId: string, minutes: number) =>
      this.post<{ success: boolean; minutes: number }>(`/live-sessions/${id}/chat/timeout`, { userId, minutes }),
    clearChat: (id: string) => this.post<{ success: boolean }>(`/live-sessions/${id}/chat/clear`, {}),
    getEntryListen: (id: string, entryId: string) =>
      this.get<import("@platform/types").HostEntryListen>(`/live-sessions/${id}/queue/entries/${entryId}/listen`),

    /** Host: what happened in the live, newest first */
    getActivity: (id: string, before?: number) =>
      this.get<import("@platform/types").LiveActivityResponse>(`/live-sessions/${id}/activity${before !== undefined ? `?before=${before}` : ""}`),

    /** Host: a cheap check of the live, with queue changes since a sequence number */
    getSync: (id: string, after?: number) =>
      this.get<import("@platform/types").LiveSyncState>(`/live-sessions/${id}/sync${after !== undefined ? `?after=${after}` : ""}`),

    /** Host: star or unstar a song as a pick of the night (up to 3 per live) */
    setHostPick: (id: string, entryId: string, picked: boolean) =>
      this.post<{ success: boolean }>(`/live-sessions/${id}/queue/entries/${entryId}/pick`, { picked }),
    /** The host's picks of the night in a live */
    getPicks: (id: string) => this.get<import("@platform/types").LivePick[]>(`/live-sessions/${id}/picks`),
    getBoostOptions: (id: string, entryId: string) =>
      this.get<import("@platform/types").BoostOptions>(`/live-sessions/${id}/queue/entries/${entryId}/boost-options`),
    /** Pay to move someone else's waiting song up; returns the checkout page */
    boostEntry: (
      id: string,
      entryId: string,
      tierSnapshotId: string,
      idempotencyKey: string,
      /** Multi-song tiers: what fills the other slots */
      extras?: { boostQueueEntryIds?: string[]; randomFreeLineCount?: number; confirmEmptySlots?: boolean },
    ) =>
      this.post<{ checkoutUrl: string | null; paymentId: string; amountCents: number }>(
        `/live-sessions/${id}/queue/entries/${entryId}/boost`,
        { tierSnapshotId, ...(extras ?? {}) },
        { headers: { "idempotency-key": idempotencyKey } },
      ),
    /** Your songs waiting in this live, with place in line and rough wait */
    getMyPositions: (id: string) => this.get<import("@platform/types").MyQueuePosition[]>(`/live-sessions/${id}/my-positions`),
    getPublic: () =>
      this.get<import("@platform/types").PublicLiveSessionSummary[]>(
        "/live-sessions/public",
      ),

    getPublicList: () =>
      this.get<import("@platform/types").PublicLiveSessionSummary[]>(
        "/live-sessions/public",
      ),

    getPublicById: (id: string) =>
      this.get<import("@platform/types").PublicLiveSessionDetail>(
        `/live-sessions/${id}/public`,
      ),

    /** Host only: waiting queue plus recent history, with links and submitters. */
    getHostQueue: (id: string) =>
      this.get<import("@platform/types").HostQueueResponse>(`/live-sessions/${id}/host-queue`),

    getPublicQueue: (id: string) =>
      this.get<import("@platform/types").PublicQueueEntry[]>(
        `/live-sessions/${id}/queue/public`,
      ),

    getWeeklyTop3: (id: string, date?: string) =>
      this.get<import("@platform/types").WeeklyTop3Response>(
        `/live-sessions/${id}/weekly-top3${date ? `?date=${encodeURIComponent(date)}` : ""}`,
      ),

    /** What you can send right now; with an artist, that artist's own limits count too */
    getSubmissionEligibility: (id: string, artistIdentityId?: string | null) =>
      this.get<import("@platform/types").SubmissionEligibilityResponse>(
        `/live-sessions/${id}/submission-eligibility${artistIdentityId ? `?artistIdentityId=${artistIdentityId}` : ""}`,
      ),

    createSubmission: (
      id: string,
      data: import("@platform/types").CreateSubmissionDto,
      idempotencyKey: string,
    ) =>
      this.post<import("@platform/types").CreateSubmissionResponse>(
        `/live-sessions/${id}/submissions`,
        data,
        {
          headers: {
            "idempotency-key": idempotencyKey,
          },
        },
      ),

    create: (data: {
      stationId: string;
      liveTitle: string;
      primaryStreamingPlatform: string;
      savedProfileUrlSnapshot: string;
    }) => this.post<any>("/live-sessions", data),

    get: (id: string) => this.get<any>(`/live-sessions/${id}`),

    start: (id: string, expectedQueueRevision?: number) =>
      this.post<any>(`/live-sessions/${id}/start`, { expectedQueueRevision }),

    pause: (id: string, expectedQueueRevision?: number) =>
      this.post<any>(`/live-sessions/${id}/pause`, { expectedQueueRevision }),

    resume: (id: string, expectedQueueRevision?: number) =>
      this.post<any>(`/live-sessions/${id}/resume`, { expectedQueueRevision }),

    end: (id: string, expectedQueueRevision?: number) =>
      this.post<any>(`/live-sessions/${id}/end`, { expectedQueueRevision }),

    getQueue: (id: string) => this.get<any[]>(`/live-sessions/${id}/queue`),

    playNext: (id: string, expectedQueueRevision?: number) =>
      this.post<{ success: boolean; returnedToQueue?: { id: string; songName: string } | null }>(`/live-sessions/${id}/queue/play-next`, {
        expectedQueueRevision,
      }),

    loadQueueEntry: (
      id: string,
      entryId: string,
      expectedQueueRevision?: number,
    ) =>
      this.post<{ success: boolean; returnedToQueue?: { id: string; songName: string } | null }>(
        `/live-sessions/${id}/queue/entries/${entryId}/load`,
        { expectedQueueRevision },
      ),

    /** Put a song from history back in the queue (end of its group). */
    /** Puts a song from history back in the queue; undo: right after a skip or remove, back in its old spot */
    requeueEntry: (id: string, entryId: string, opts: { undo?: boolean } = {}) =>
      this.post<{ success: boolean }>(`/live-sessions/${id}/queue/entries/${entryId}/requeue`, opts.undo ? { undo: true } : {}),
    reorderEntry: (
      id: string,
      entryId: string,
      data: { intent: "BEFORE" | "AFTER" | "TOP" | "BOTTOM"; targetEntryId?: string; expectedQueueRevision: number },
    ) => this.post<{ success: boolean; queueRevision: number }>(`/live-sessions/${id}/queue/entries/${entryId}/reorder`, data),
    freeSkip: (id: string) =>
      this.post<import("@platform/types").FreeSkipResponse>(`/live-sessions/${id}/queue/free-skip`, {}),
    clearHistory: (id: string) =>
      this.post<{ success: boolean }>(`/live-sessions/${id}/history/clear`, {}),

    clearPlayer: (id: string, expectedQueueRevision?: number) =>
      this.post<{ success: boolean }>(
        `/live-sessions/${id}/queue/player/clear`,
        { expectedQueueRevision },
      ),

    moveToNext: (id: string, entryId: string, expectedQueueRevision?: number) =>
      this.post<{ success: boolean }>(
        `/live-sessions/${id}/queue/entries/${entryId}/move-to-next`,
        { expectedQueueRevision },
      ),

    skipQueueEntry: (
      id: string,
      entryId: string,
      expectedQueueRevision?: number,
    ) =>
      this.post<{ success: boolean }>(
        `/live-sessions/${id}/queue/entries/${entryId}`,
        { expectedQueueRevision, action: "SKIP" },
      ),

    completeQueueEntry: (
      id: string,
      entryId: string,
      expectedQueueRevision?: number,
    ) =>
      this.post<{ success: boolean }>(
        `/live-sessions/${id}/queue/entries/${entryId}`,
        { expectedQueueRevision, action: "COMPLETE" },
      ),

    removeQueueEntry: (
      id: string,
      entryId: string,
      expectedQueueRevision?: number,
    ) =>
      this.delete<{ success: boolean }>(
        `/live-sessions/${id}/queue/entries/${entryId}${
          expectedQueueRevision !== undefined
            ? `?expectedQueueRevision=${expectedQueueRevision}`
            : ""
        }`,
      ),

    changeEntryTier: (
      id: string,
      entryId: string,
      data: import("@platform/types").HostTierChangeInput,
    ) =>
      this.post<{ success: boolean; message?: string }>(
        `/live-sessions/${id}/queue/entries/${entryId}/tier`,
        data,
      ),

    updateConfiguration: (id: string, data: any) =>
      this.patch<{ success: boolean }>(`/live-sessions/${id}/configuration`, data),
  };

  // Uploaded pictures (profile, artist, station)
  public media = {
    createImageUploadUrl: (data: {
      purpose: "avatar" | "artist" | "station-profile" | "station-banner" | "submission-artwork" | "badge" | "event-poster" | "song-wars";
      mimeType: string;
      fileSize: number;
    }) =>
      this.post<{ uploadUrl: string; objectKey: string; imageUrl: string; maxBytes: number }>(
        "/media/images/upload-url",
        data,
      ),
  };

  // Submissions API
  public submissions = {
    /** Swap a waiting song for another track from your library (you must own its artist) */
    /** Rename a waiting song as it shows in the host's queue */
    renameSong: (submissionId: string, data: { songName?: string; artistName?: string }) =>
      this.patch<{ success: boolean; songName: string; artistName: string }>(`/submissions/${submissionId}/details`, data),
    swapSong: (submissionId: string, sourceTrackId: string) =>
      this.patch<{ success: boolean; songName: string; artistName: string }>(`/submissions/${submissionId}/song`, {
        sourceTrackId,
      }),

    /** New artwork for a waiting song (uploaded image key), or null for the track's own */
    changeArtwork: (submissionId: string, imageKey: string | null) =>
      this.patch<{ success: boolean }>(`/submissions/${submissionId}/artwork`, { imageKey }),

    /** Your songs (sent by you or under your artist); pass a live to get just that one */
    getMine: (liveSessionId?: string) =>
      this.get<import("@platform/types").UserSubmissionSummary[]>(
        liveSessionId ? `/submissions/mine?liveSessionId=${liveSessionId}` : "/submissions/mine",
      ),

    /** Backed out of Stripe's checkout page: release the unpaid songs now. */
    cancelCheckout: (paymentId: string) =>
      this.post<{ cancelled: boolean }>(`/submissions/payments/${paymentId}/cancel`, {}),

    getUpgradeOptions: (submissionId: string) =>
      this.get<import("@platform/types").UpgradeOptions>(
        `/submissions/${submissionId}/upgrade-options`,
      ),

    upgrade: (
      submissionId: string,
      data: import("@platform/types").UpgradeSubmissionDto,
      idempotencyKey: string,
    ) =>
      this.post<import("@platform/types").UpgradeSubmissionResponse>(
        `/submissions/${submissionId}/upgrade`,
        data,
        {
          headers: {
            "idempotency-key": idempotencyKey,
          },
        },
      ),
  };

  // Tracks API
  public tracks = {
    list: () =>
      this.get<import("@platform/types").TrackSummary[]>("/tracks"),

    get: (trackId: string) =>
      this.get<import("@platform/types").TrackSummary>(`/tracks/${trackId}`),

    createUploadUrl: (dto: import("@platform/types").CreateTrackUploadUrlDto) =>
      this.post<import("@platform/types").CreateUploadUrlResponse>(
        "/tracks/upload-url",
        dto,
      ),

    /** Adds a track by link: YouTube, Spotify, Apple Music, SoundCloud, Suno, ... */
    createFromLink: (dto: {
      url: string;
      songName: string;
      artistName: string;
      albumName?: string;
      explicitContent?: boolean;
      durationSeconds?: number;
    }) => this.post<import("@platform/types").TrackSummary>("/tracks/link", dto),

    createArtworkUploadUrl: (
      trackId: string,
      dto: { originalFilename: string; mimeType: string; fileSize: number },
    ) =>
      this.post<{ artworkUploadIntentId: string; uploadUrl: string; expiresAt: string }>(
        `/tracks/${trackId}/artwork/upload-url`,
        dto,
      ),

    completeArtworkUpload: (trackId: string, artworkUploadIntentId: string) =>
      this.post<{ success: boolean }>(`/tracks/${trackId}/artwork/complete`, { artworkUploadIntentId }),

    completeUpload: (trackId: string, uploadIntentId: string) =>
      this.post<{ success: boolean }>(`/tracks/${trackId}/upload-complete`, {
        uploadIntentId,
      }),

    /** Edit a library song; artistName files it under that artist (made if new), url replaces a link song's link */
    update: (
      trackId: string,
      data: Partial<import("@platform/types").TrackSummary> & { artistName?: string; url?: string },
    ) =>
      this.patch<import("@platform/types").TrackSummary>(`/tracks/${trackId}`, data),

    delete: (trackId: string) =>
      this.delete<{ success: boolean }>(`/tracks/${trackId}`),

    download: (trackId: string, versionId?: string) =>
      this.post<{ downloadUrl: string; mimeType?: string }>(
        `/tracks/${trackId}/download`,
        { versionId },
      ),
  };

  // Reports: flag a song or a host for the admins
  public reports = {
    create: (data: {
      targetType: import("@platform/types").ReportTargetType;
      /** Queue entry id for a song; station id or slug for a host */
      targetId: string;
      reason: import("@platform/types").ReportReason;
      details?: string;
    }) => this.post<{ success: boolean; reportId: string; updated: boolean }>("/reports", data),
  };

  // Tips: anyone can tip a host (signing in is optional), live or not
  public tips = {
    create: (hostname: string, data: import("@platform/types").CreateTipInput) =>
      this.post<import("@platform/types").CreateTipResponse>(`/stations/${encodeURIComponent(hostname)}/tips`, data),
    cancel: (tipId: string) => this.post<{ cancelled: boolean }>(`/tips/${tipId}/cancel`, {}),
  };

  // Auth API
  public auth = {
    getMe: () => this.get<{ user: import("@platform/types").UserProfile | null }>("/auth/me"),
    login: (data: { emailOrUsername?: string; email?: string; password?: string; passwordPlain?: string }) =>
      this.post<{ success: boolean; user?: import("@platform/types").UserProfile }>("/auth/login", {
        email: data.email || data.emailOrUsername,
        password: data.password || data.passwordPlain,
      }),
    register: (data: {
      email: string;
      username: string;
      displayName: string;
      password: string;
      passwordConfirmation?: string;
      confirmPassword?: string;
      acceptTerms?: boolean;
      termsVersion?: string;
    }) =>
      this.post<{
        success: boolean;
        message?: string;
        user?: import("@platform/types").UserProfile;
      }>("/auth/register", {
        email: data.email,
        username: data.username,
        displayName: data.displayName,
        password: data.password,
        passwordConfirmation:
          data.passwordConfirmation || data.confirmPassword || "",
        acceptTerms: data.acceptTerms ?? true,
        termsVersion: data.termsVersion,
      }),
    logout: () => this.post<{ success: boolean }>("/auth/logout"),
    verifyEmail: (data: { token: string }) =>
      this.post<{ success: boolean; message?: string }>("/auth/verify-email", data),
    /** Sends a fresh verification link to the signed-in person's email */
    resendVerification: () =>
      this.post<{ success: boolean; message?: string }>("/auth/send-verification", {}),
    requestPasswordReset: (data: { email: string }) =>
      this.post<{ success: boolean; message?: string }>("/auth/forgot-password", data),
    confirmPasswordReset: (data: { token: string; password: string }) =>
      this.post<{ success: boolean; message?: string }>("/auth/reset-password", data),
  };

  // User Account & Settings API
  public account = {
    getProfile: () =>
      this.get<import("@platform/types").UserProfile>("/account/profile"),
    updateProfile: (data: import("@platform/types").UpdateUserProfileDto) =>
      this.patch<import("@platform/types").UserProfile>("/account/profile", data),
    changePassword: (data: import("@platform/types").ChangePasswordDto) =>
      this.post<{ success: boolean; message?: string }>(
        "/account/change-password",
        data,
      ),
    getSessions: () =>
      this.get<import("@platform/types").UserSessionInfo[]>("/account/sessions"),
    revokeSession: (sessionId: string) =>
      this.delete<{ success: boolean }>(`/account/sessions/${sessionId}`),
    logoutAll: () =>
      this.post<{ success: boolean }>("/account/logout-all"),
    getSecurityLogs: () =>
      this.get<import("@platform/types").SecurityEventLog[]>(
        "/account/security-logs",
      ),
    getPreferences: () =>
      this.get<import("@platform/types").UserPreferencesDto>(
        "/account/preferences",
      ),
    updatePreferences: (data: Partial<import("@platform/types").UserPreferencesDto>) =>
      this.put<import("@platform/types").UserPreferencesDto>(
        "/account/preferences",
        data,
      ),
    getArtists: () =>
      this.get<import("@platform/types").ArtistIdentitySummary[]>("/account/artists"),
    createArtist: (data: import("@platform/types").CreateArtistIdentityDto) =>
      this.post<import("@platform/types").ArtistIdentity>("/account/artists", data),
    getArtist: (id: string) =>
      this.get<import("@platform/types").ArtistIdentity>(`/account/artists/${id}`),
    updateArtist: (id: string, data: import("@platform/types").UpdateArtistIdentityDto) =>
      this.patch<import("@platform/types").ArtistIdentity>(`/account/artists/${id}`, data),
    deleteArtist: (id: string) =>
      this.delete<{ success: boolean; message?: string }>(`/account/artists/${id}`),
  };

  // Artist Identities Top-Level API
  public artists = {
    list: () =>
      this.get<import("@platform/types").ArtistIdentitySummary[]>("/account/artists"),
    get: (id: string) =>
      this.get<import("@platform/types").ArtistIdentity>(`/account/artists/${id}`),
    create: (data: import("@platform/types").CreateArtistIdentityDto) =>
      this.post<import("@platform/types").ArtistIdentity>("/account/artists", data),
    update: (id: string, data: import("@platform/types").UpdateArtistIdentityDto) =>
      this.patch<import("@platform/types").ArtistIdentity>(`/account/artists/${id}`, data),
    delete: (id: string) =>
      this.delete<{ success: boolean; message?: string }>(`/account/artists/${id}`),
  };

  // Theme & Branding API
  public theme = {
    getPublic: () =>
      this.get<import("@platform/types").PublicThemeConfig>("/theme/public"),
  };

  // Public Profiles API
  public profiles = {
    get: (username: string) =>
      this.get<import("@platform/types").PublicUserProfile>(`/profile/${username}`),
    /** Top-bar people search: up to 8 people matching a name or artist name */
    searchPeople: (q: string) =>
      this.get<import("@platform/types").PeopleSearchResult[]>(`/people/search?q=${encodeURIComponent(q)}`),
  };

  // Host Overlays API
  public overlays = {
    getByStation: (hostname: string) =>
      this.get<{
        stationName: string;
        hostname: string;
        isLive: boolean;
        nowPlaying: import("@platform/types").PublicQueueEntry | null;
        theme: {
          style: string;
          accentColor: string;
        };
      }>(`/overlay/${hostname}`),
    /** Tips and priority purchases since the last poll (pass back the previous "now") */
    getAlerts: (hostname: string, since?: string) =>
      this.get<import("@platform/types").OverlayAlertsResponse>(
        `/overlay/${hostname}/alerts${since ? `?since=${encodeURIComponent(since)}` : ""}`,
      ),
    /** The next few songs after the loaded one */
    getUpNext: (hostname: string, count = 3) =>
      this.get<import("@platform/types").OverlayUpNextResponse>(`/overlay/${hostname}/up-next?count=${count}`),
  };

  // Public Stations API
  public stations = {
    /** Whether a station takes songs without an account right now */
    guestStatus: (slug: string) =>
      this.get<import("@platform/types").GuestSubmitStatus>(`/public/stations/${encodeURIComponent(slug)}/guest`),
    /** A fresh human-check question for the guest form */
    guestChallenge: (slug: string) =>
      this.get<import("@platform/types").GuestChallenge>(`/public/stations/${encodeURIComponent(slug)}/guest/challenge`),
    /** Send a song link to the free line without an account */
    guestSubmit: (slug: string, data: import("@platform/types").GuestSubmitRequest) =>
      this.post<import("@platform/types").GuestSubmitResult>(`/public/stations/${encodeURIComponent(slug)}/guest`, data),
    /** Start sending a song file without an account: answers with where to upload it */
    guestFileStart: (slug: string, data: import("@platform/types").GuestFileRequest) =>
      this.post<import("@platform/types").GuestFileStart>(`/public/stations/${encodeURIComponent(slug)}/guest/file`, data),
    /** The file is uploaded: have it checked */
    guestFileUploaded: (slug: string, ticket: string) =>
      this.post<{ success: boolean }>(`/public/stations/${encodeURIComponent(slug)}/guest/file/uploaded`, { ticket }),
    /** Puts the checked file in the free line; ask again while it's CHECKING */
    guestFileSend: (slug: string, ticket: string) =>
      this.post<import("@platform/types").GuestFileResult>(`/public/stations/${encodeURIComponent(slug)}/guest/file/send`, { ticket }),
    list: () =>
      this.get<import("@platform/types").StationSummary[]>("/stations"),

    getByHostname: (hostname: string) =>
      this.get<import("@platform/types").PublicStationDetail>(`/stations/${hostname}`),

    getWeeklyTop3: (hostname: string, date?: string) =>
      this.get<import("@platform/types").WeeklyTop3Response>(
        `/stations/${hostname}/weekly-top3${date ? `?date=${encodeURIComponent(date)}` : ""}`,
      ),

    /** Your rating of this host, and whether you can rate yet */
    getMyRating: (hostname: string) =>
      this.get<import("@platform/types").MyHostRating>(`/stations/${hostname}/my-rating`),

    /** Rate a host in half stars: 1 = 0.5 stars … 10 = 5 stars */
    rateHost: (hostname: string, halfStars: number) =>
      this.put<import("@platform/types").MyHostRating>(`/stations/${hostname}/rating`, { halfStars }),

    removeRating: (hostname: string) =>
      this.delete<import("@platform/types").MyHostRating>(`/stations/${hostname}/rating`),

    /** A skip sale the host is running right now (null when there isn't one) */
    getSkipSale: (hostname: string) =>
      this.get<import("@platform/types").PublicSkipSale | null>(`/stations/${hostname}/skip-sale`),

    /** Names only; enabled=false when the host hid the list */
    /** Songs played in the live that's on now, or else in the last one */
    getPlayed: (hostname: string) =>
      this.get<import("@platform/types").StationPlayedResponse>(`/stations/${hostname}/played`),

    getTopSupporters: (hostname: string) =>
      this.get<import("@platform/types").TopSupportersResponse>(`/stations/${hostname}/top-supporters`),

    /** Follower count, and whether you follow */
    getFollow: (hostname: string) => this.get<import("@platform/types").FollowStatus>(`/stations/${hostname}/follow`),
    /** Follow (or change email alerts when already following) */
    follow: (hostname: string, emailAlerts?: boolean) =>
      this.post<import("@platform/types").FollowStatus>(`/stations/${hostname}/follow`, emailAlerts === undefined ? {} : { emailAlerts }),
    unfollow: (hostname: string) => this.delete<import("@platform/types").FollowStatus>(`/stations/${hostname}/follow`),
  };

  // Moderating someone's station
  /** Song battles: viewers vote between two songs; the host runs the game */
  public battles = {
    state: (sessionId: string) => this.get<import("@platform/types").BattleState>(`/live-sessions/${sessionId}/battle`),
    hostState: (sessionId: string) =>
      this.get<import("@platform/types").HostBattleState>(`/live-sessions/${sessionId}/battle/host`),
    getSettings: () => this.get<import("@platform/types").BattleSettings>("/host/station/battle-settings"),
    saveSettings: (settings: Partial<import("@platform/types").BattleSettings>) =>
      this.put<import("@platform/types").BattleSettings>("/host/station/battle-settings", settings),
    startGame: (sessionId: string) => this.post<{ success: boolean }>(`/live-sessions/${sessionId}/battle/game/start`, {}),
    endGame: (sessionId: string) => this.post<{ success: boolean }>(`/live-sessions/${sessionId}/battle/game/end`, {}),
    setupNext: (sessionId: string, opts: { vacateChampion?: boolean } = {}) =>
      this.post<{ success: boolean; battleId: string }>(`/live-sessions/${sessionId}/battle/next`, opts),
    swap: (sessionId: string, battleId: string, side: "A" | "B", entryId?: string) =>
      this.post<{ success: boolean }>(`/live-sessions/${sessionId}/battle/${battleId}/swap`, { side, entryId }),
    startVoting: (sessionId: string, battleId: string) =>
      this.post<{ success: boolean }>(`/live-sessions/${sessionId}/battle/${battleId}/voting/start`, {}),
    closeVoting: (sessionId: string, battleId: string) =>
      this.post<{ success: boolean }>(`/live-sessions/${sessionId}/battle/${battleId}/voting/close`, {}),
    pickWinner: (sessionId: string, battleId: string, side: "A" | "B") =>
      this.post<{ success: boolean }>(`/live-sessions/${sessionId}/battle/${battleId}/winner`, { side }),
    cancel: (sessionId: string, battleId: string) =>
      this.post<{ success: boolean }>(`/live-sessions/${sessionId}/battle/${battleId}/cancel`, {}),
    vote: (sessionId: string, battleId: string, side: "A" | "B") =>
      this.post<{ success: boolean; side: "A" | "B" }>(`/live-sessions/${sessionId}/battle/${battleId}/vote`, { side }),
  };

  public mod = {
    stations: () => this.get<import("@platform/types").ModeratedStation[]>("/mod/stations"),
    check: (slug: string) => this.get<{ moderator: boolean }>(`/mod/stations/${slug}/check`),
    queue: (slug: string) => this.get<import("@platform/types").ModQueueResponse>(`/mod/stations/${slug}/queue`),
    remove: (slug: string, entryId: string) => this.post<unknown>(`/mod/stations/${slug}/queue/${entryId}/remove`, {}),
    playNext: (slug: string, entryId: string) => this.post<unknown>(`/mod/stations/${slug}/queue/${entryId}/play-next`, {}),
    /** What happened in the live; modsOnly shows just moderators' actions */
    activity: (slug: string, before?: number, modsOnly = false) => {
      const q = [modsOnly ? "mods=1" : "", before !== undefined ? `before=${before}` : ""].filter(Boolean).join("&");
      return this.get<import("@platform/types").LiveActivityResponse>(`/mod/stations/${slug}/activity${q ? `?${q}` : ""}`);
    },
  };

  // Your follows and notifications
  public me = {
    following: () => this.get<import("@platform/types").FollowedStation[]>("/me/following"),
    notifications: () => this.get<import("@platform/types").NotificationsResponse>("/me/notifications"),
    /** Mark one notification read, or all of them */
    readNotifications: (id?: string) => this.post<{ success: boolean }>("/me/notifications/read", id ? { id } : {}),
  };

  // Site-wide charts
  public charts = {
    /** Most-played songs across every host this week */
    getWeeklyTop3: (date?: string) =>
      this.get<import("@platform/types").WeeklyTop3Response>(
        `/weekly-top3${date ? `?date=${encodeURIComponent(date)}` : ""}`,
      ),
  };

  // Host Studio & Station Management API
  public host = {
    /** Pops a test alert on the host's alerts overlay */
    sendOverlayTestAlert: () => this.post<{ success: boolean }>("/host/station/overlay-test-alert", {}),
    /** People who help run your queue */
    getModerators: () => this.get<import("@platform/types").StationModeratorSummary[]>("/host/station/moderators"),
    addModerator: (username: string) =>
      this.post<import("@platform/types").StationModeratorSummary[]>("/host/station/moderators", { username }),
    removeModerator: (userId: string) =>
      this.delete<import("@platform/types").StationModeratorSummary[]>(`/host/station/moderators/${userId}`),
    /** Your recent finished lives, and how each went */
    getLives: () => this.get<import("@platform/types").LiveRecapListItem[]>("/host/lives"),
    getLiveRecap: (id: string) => this.get<import("@platform/types").LiveRecap>(`/host/lives/${id}/recap`),
    /** Weekly schedule shown on your station page */
    getSchedule: () => this.get<import("@platform/types").ScheduleSlot[]>("/host/station/schedule"),
    setSchedule: (timeZone: string, slots: import("@platform/types").ScheduleSlotInput[]) =>
      this.put<import("@platform/types").ScheduleSlot[]>("/host/station/schedule", { timeZone, slots }),

    /** Top 3 supporters with amounts (host only) */
    getTopSupporters: () =>
      this.get<import("@platform/types").HostTopSupportersResponse>("/host/station/top-supporters"),

    getWeeklyTop3: (date?: string) =>
      this.get<import("@platform/types").WeeklyTop3Response>(
        `/host/station/weekly-top3${date ? `?date=${encodeURIComponent(date)}` : ""}`,
      ),

    getOnboardingStatus: () =>
      this.get<import("@platform/types").HostOnboardingStatus>("/host/onboarding-status"),

    apply: (data: import("@platform/types").CreateHostApplicationDto) =>
      this.post<import("@platform/types").HostApplicationSummary>("/host/apply", data),

    /** Edit your application while it is still waiting for review. */
    updateApplication: (data: import("@platform/types").UpdateHostApplicationDto) =>
      this.patch<import("@platform/types").HostOnboardingStatus>("/host/application", data),

    createStripeConnectLink: () =>
      this.post<import("@platform/types").StripeConnectLinkResponse>("/host/stripe/connect"),

    getStripeStatus: () =>
      this.get<import("@platform/types").StripeConnectStatusResponse>("/host/stripe/status"),

    /** Re-checks the Connect account with Stripe (e.g. after returning from onboarding). */
    syncStripeStatus: () =>
      this.post<import("@platform/types").StripeConnectStatusResponse>("/host/stripe/status"),

    /** @deprecated use syncStripeStatus */
    verifyStripeTest: () =>
      this.post<import("@platform/types").StripeConnectStatusResponse>("/host/stripe/status"),

    getStation: () =>
      this.get<import("@platform/types").HostStationDetail>("/host/station"),

    /** Your lives over the last N days (default 30), with totals and averages */
    getInsights: (days?: number) =>
      this.get<import("@platform/types").HostInsights>(`/host/insights${days ? `?days=${days}` : ""}`),

    /** Pass the queue: hosts live now who could take your free-line songs */
    passTargets: () => this.get<import("@platform/types").QueuePassTarget[]>("/host/pass/targets"),
    passState: () => this.get<import("@platform/types").QueuePassState>("/host/pass"),
    offerPass: (toStationId: string) =>
      this.post<import("@platform/types").QueuePassSummary>("/host/pass", { toStationId }),
    acceptPass: (id: string) => this.post<import("@platform/types").QueuePassSummary>(`/host/pass/${id}/accept`, {}),
    declinePass: (id: string) => this.post<{ success: boolean }>(`/host/pass/${id}/decline`, {}),
    cancelPass: (id: string) => this.post<{ success: boolean }>(`/host/pass/${id}/cancel`, {}),

    /** Collab lives: share one queue with other hosts and split its money */
    collabState: () => this.get<import("@platform/types").CollabState>("/host/collab"),
    collabTargets: (q: string) =>
      this.get<import("@platform/types").CollabTarget[]>(`/host/collab/targets?q=${encodeURIComponent(q)}`),
    startCollab: (split: import("@platform/types").CollabSplitInput) =>
      this.post<import("@platform/types").CollabState>("/host/collab", split),
    updateCollabSplit: (id: string, split: import("@platform/types").CollabSplitInput) =>
      this.put<import("@platform/types").CollabState>(`/host/collab/${id}/split`, split),
    acceptCollab: (id: string) => this.post<import("@platform/types").CollabState>(`/host/collab/${id}/accept`, {}),
    declineCollab: (id: string) => this.post<import("@platform/types").CollabState>(`/host/collab/${id}/decline`, {}),
    leaveCollab: (id: string) => this.post<import("@platform/types").CollabState>(`/host/collab/${id}/leave`, {}),
    endCollab: (id: string) => this.post<import("@platform/types").CollabState>(`/host/collab/${id}/end`, {}),

    /** Stream Deck control keys */
    controlKeys: () => this.get<import("@platform/types").ControlKeySummary[]>("/host/control-keys"),
    createControlKey: (label?: string) =>
      this.post<import("@platform/types").NewControlKey>("/host/control-keys", { label }),
    revokeControlKey: (id: string) => this.delete<{ success: boolean }>(`/host/control-keys/${id}`),

    /** Saved Go Live presets */
    getShowPresets: () =>
      this.get<import("@platform/types").ShowPresetsResponse>("/host/station/presets"),

    /** Replaces the saved Go Live presets */
    saveShowPresets: (items: import("@platform/types").ShowPreset[]) =>
      this.put<import("@platform/types").ShowPresetsResponse>("/host/station/presets", { items }),

    updateStation: (data: import("@platform/types").UpdateStationDto) =>
      this.patch<import("@platform/types").HostStationDetail>("/host/station", data),

    /** The host agreed to the streaming terms (first time they stream on TheQueue) */
    acceptOnSiteStreamingTerms: () => this.post<{ success: boolean }>("/host/on-site-streaming/terms", {}),
    goLive: (data: import("@platform/types").GoLiveDto) =>
      this.post<import("@platform/types").PublicLiveSessionDetail>("/host/go-live", data),

    listBlocked: () =>
      this.get<import("@platform/types").StationBlockedUserSummary[]>("/host/station/blocked"),

    /** Blocks whoever submitted this queue entry from submitting to your station. */
    blockSubmitter: (data: { queueEntryId: string; reason?: string; removeQueued?: boolean }) =>
      this.post<{ blocked: import("@platform/types").StationBlockedUserSummary; removed: number }>(
        "/host/station/blocked",
        data,
      ),

    unblock: (userId: string) =>
      this.delete<{ success: boolean }>(`/host/station/blocked/${userId}`),

    goOffline: () =>
      this.post<{ success: boolean; message: string }>("/host/go-offline"),

    getPriorityTiers: () =>
      this.get<import("@platform/types").StationPriorityTier[]>("/host/station/tiers"),

    /** The running skip sale (if any) and each tier's sale price */
    getSkipSale: () => this.get<import("@platform/types").HostSkipSaleStatus>("/host/station/skip-sale"),

    /** Start a skip sale now (replaces a running one). amount: percent off, or cents off */
    startSkipSale: (data: { kind: "PERCENT" | "AMOUNT"; amount: number; durationMinutes: number; tierIds: string[] }) =>
      this.put<import("@platform/types").HostSkipSaleStatus>("/host/station/skip-sale", data),

    endSkipSale: () => this.delete<import("@platform/types").HostSkipSaleStatus>("/host/station/skip-sale"),

    createPriorityTier: (data: import("@platform/types").CreateStationPriorityTierDto) =>
      this.post<import("@platform/types").StationPriorityTier>("/host/station/tiers", data),

    updatePriorityTier: (tierId: string, data: import("@platform/types").UpdateStationPriorityTierDto) =>
      this.patch<import("@platform/types").StationPriorityTier>(`/host/station/tiers/${tierId}`, data),

    deletePriorityTier: (tierId: string) =>
      this.delete<{ success: boolean; message: string }>(`/host/station/tiers/${tierId}`),

    reorderPriorityTiers: (data: import("@platform/types").ReorderStationPriorityTiersDto) =>
      this.post<import("@platform/types").StationPriorityTier[]>("/host/station/tiers/reorder", data),

    /** Income totals, per year and per broadcast. `timeZone` sets year boundaries. */
    getPayments: (timeZone?: string) =>
      this.get<import("@platform/types").HostPaymentsOverview>(
        `/host/payments${timeZone ? `?tz=${encodeURIComponent(timeZone)}` : ""}`,
      ),
    getEarnings: (timeZone?: string) =>
      this.get<import("@platform/types").HostEarningsSummary>(
        `/host/earnings${timeZone ? `?tz=${encodeURIComponent(timeZone)}` : ""}`,
      ),

    getLiveEarnings: (liveSessionId: string) =>
      this.get<import("@platform/types").HostLiveEarnings>(`/host/earnings/live/${liveSessionId}`),

    /** One-time link into the host's Stripe Express dashboard. */
    getStripeDashboardLink: () =>
      this.post<{ url: string }>("/host/stripe/dashboard-link"),
  };

  // Admin Customization & Management API
  public admin = {
    /** Open (default) or closed reports, with the open count */
    getReports: (status: "open" | "closed" = "open") =>
      this.get<{ items: import("@platform/types").AdminReportItem[]; openCount: number }>(`/admin/reports?status=${status}`),
    resolveReport: (reportId: string, action: import("@platform/types").ReportAction, notes?: string) =>
      this.post<{ success: boolean }>(`/admin/reports/${reportId}/resolve`, { action, notes }),

    /** Built-in badge levels (with any uploaded artwork) and custom badges */
    getBadges: () =>
      this.get<{
        builtIn: import("@platform/types").AdminBuiltInBadge[];
        custom: import("@platform/types").AdminCustomBadge[];
      }>("/admin/badges"),
    /** Upload key for a built-in badge's artwork, or null to go back to the default design */
    setBadgeArtwork: (badgeKey: string, image: string | null) =>
      this.put<{ success: boolean }>(`/admin/badges/artwork/${encodeURIComponent(badgeKey)}`, { image }),
    createBadge: (data: { name: string; description: string; audience: import("@platform/types").BadgeAudience; image?: string | null }) =>
      this.post<{ success: boolean; id: string }>("/admin/badges", data),
    updateBadge: (
      id: string,
      data: Partial<{ name: string; description: string; audience: import("@platform/types").BadgeAudience; image: string | null; archived: boolean }>,
    ) => this.patch<{ success: boolean }>(`/admin/badges/${id}`, data),
    /** One person's Top Host status and hand-awarded badges */
    getUserRecognition: (userId: string) =>
      this.get<import("@platform/types").AdminUserRecognition>(`/admin/badges/users/${userId}`),
    getBadgeAwards: (id: string) => this.get<import("@platform/types").AdminBadgeAward[]>(`/admin/badges/${id}/awards`),
    awardBadge: (id: string, username: string, note?: string) =>
      this.post<{ success: boolean }>(`/admin/badges/${id}/awards`, { username, note }),
    /** Everyone, A to Z, for the badge award pick list */
    getBadgePeople: () => this.get<import("@platform/types").AdminBadgePerson[]>("/admin/badges/people"),
    /** Give one badge to many people at once */
    awardBadgeToMany: (id: string, userIds: string[], note?: string) =>
      this.post<{ success: boolean; awarded: number; alreadyHad: number }>(`/admin/badges/${id}/awards/bulk`, { userIds, note }),
    revokeBadge: (id: string, userId: string) => this.delete<{ success: boolean }>(`/admin/badges/${id}/awards/${userId}`),

    /** Trusted ("Top Host"): AUTO = earned, ALWAYS = permanent, NEVER */
    setHostTrust: (hostProfileId: string, override: import("@platform/types").HostTrustOverride, reason?: string) =>
      this.put<{ success: boolean; trust?: import("@platform/types").HostTrustStatus }>(
        `/admin/hosts/${hostProfileId}/trust`,
        { override, reason },
      ),

    /** Sound check (beta): give a host automatic defect markers, or take it away */
    setHostSoundCheck: (hostProfileId: string, enabled: boolean, reason?: string) =>
      this.put<{ success: boolean; soundCheckEnabled: boolean }>(`/admin/hosts/${hostProfileId}/sound-check`, { enabled, reason }),

    /** Streaming audio on TheQueue: block a host from it, or allow them again */
    setHostOnSiteStreaming: (hostProfileId: string, blocked: boolean, reason?: string) =>
      this.put<{ success: boolean; onSiteStreamingBlocked: boolean }>(`/admin/hosts/${hostProfileId}/on-site-streaming`, {
        blocked,
        reason,
      }),

    getCustomization: () =>
      this.get<import("@platform/types").AdminCustomizationConfig>(
        "/admin/customization",
      ),
    updateCustomization: (data: import("@platform/types").UpdateCustomizationDto) =>
      this.put<import("@platform/types").AdminCustomizationConfig>(
        "/admin/customization",
        data,
      ),
    resetCustomization: () =>
      this.post<import("@platform/types").AdminCustomizationConfig>(
        "/admin/customization/reset",
      ),
    createAssetUploadUrl: (data: { assetType: "logo" | "favicon" | "artwork" | "song-wars"; mimeType: string }) =>
      this.post<{ uploadUrl: string; assetUrl: string }>(
        "/admin/customization/assets/upload-url",
        data,
      ),
    getHostApplications: (status?: string) =>
      this.get<import("@platform/types").HostApplicationSummary[]>(
        `/admin/host-applications${status ? `?status=${status}` : ""}`,
      ),
    approveHostApplication: (id: string) =>
      this.post<{ success: boolean; message: string; station?: import("@platform/types").StationSummary }>(
        `/admin/host-applications/${id}/approve`,
      ),
    rejectHostApplication: (id: string, data?: { reason?: string }) =>
      this.post<{ success: boolean; message: string }>(
        `/admin/host-applications/${id}/reject`,
        data,
      ),
    suspendHost: (id: string, data?: { reason?: string }) =>
      this.post<{ success: boolean; message: string }>(
        `/admin/host-applications/${id}/suspend`,
        data,
      ),
    /** Removes an application at any stage (ends hosting if it was approved). */
    removeHostApplication: (id: string, data?: { reason?: string }) =>
      this.post<{ success: boolean; message: string; hostingEnded: boolean }>(
        `/admin/host-applications/${id}/remove`,
        data,
      ),
    getPlatformSettings: () =>
      this.get<import("@platform/types").PlatformSettingsDto>(
        "/admin/platform-settings",
      ),
    updatePlatformSettings: (data: import("@platform/types").UpdatePlatformSettingsDto) =>
      this.put<import("@platform/types").PlatformSettingsDto>(
        "/admin/platform-settings",
        data,
      ),

    // Dashboard & Metrics
    getDashboard: () =>
      this.get<import("@platform/types").AdminDashboardMetrics>("/admin/dashboard"),

    // Submissions
    getSubmissions: (query?: import("@platform/types").AdminSubmissionFilterDto) => {
      const params = new URLSearchParams();
      if (query) {
        Object.entries(query).forEach(([key, val]) => {
          if (val !== undefined && val !== null && val !== "") {
            params.append(key, String(val));
          }
        });
      }
      const qs = params.toString();
      return this.get<{ items: import("@platform/types").AdminSubmissionSummary[]; total: number; page: number; limit: number }>(
        `/admin/submissions${qs ? `?${qs}` : ""}`,
      );
    },
    getSubmission: (id: string) =>
      this.get<import("@platform/types").AdminSubmissionDetail>(`/admin/submissions/${id}`),
    moderateSubmission: (id: string, data: import("@platform/types").AdminSubmissionActionDto) =>
      this.post<{ success: boolean; message: string; submissionId: string }>(
        `/admin/submissions/${id}/action`,
        data,
      ),

    // Users
    getUsers: (query?: import("@platform/types").AdminUserFilterDto) => {
      const params = new URLSearchParams();
      if (query) {
        Object.entries(query).forEach(([key, val]) => {
          if (val !== undefined && val !== null && val !== "") {
            params.append(key, String(val));
          }
        });
      }
      const qs = params.toString();
      return this.get<{ items: import("@platform/types").AdminUserSummary[]; total: number; page: number; limit: number }>(
        `/admin/users${qs ? `?${qs}` : ""}`,
      );
    },
    getUser: (id: string) =>
      this.get<import("@platform/types").AdminUserDetail>(`/admin/users/${id}`),
    moderateUser: (id: string, data: import("@platform/types").AdminUserActionDto) =>
      this.post<{ success: boolean; message: string; userId: string }>(
        `/admin/users/${id}/action`,
        data,
      ),
    /** Is outgoing email set up? */
    getEmailStatus: () => this.get<import("@platform/types").AdminEmailStatus>("/admin/system/email"),
    /** Sends a test email to the signed-in admin */
    sendTestEmail: () => this.post<{ success: boolean; sentTo: string }>("/admin/system/email/test", {}),
    /** Permanent platform ban: signs them out, blocks sign-in and removes their uploaded media. */
    banUser: (id: string, data: { internalReason: string; userVisibleReason?: string; reasonCode?: string }) =>
      this.post<{ success: boolean }>(`/admin/users/${id}/ban`, data),
    deleteUser: (id: string) => this.post<{ success: boolean }>(`/admin/users/${id}/delete`, {}),
    removeArtist: (userId: string, artistId: string, reason: string) =>
      this.post<{ success: boolean; message: string }>(`/admin/users/${userId}/artists/${artistId}/remove`, { reason }),

    // Hosts & Stations
    getHosts: (query?: import("@platform/types").AdminHostFilterDto) => {
      const params = new URLSearchParams();
      if (query) {
        Object.entries(query).forEach(([key, val]) => {
          if (val !== undefined && val !== null && val !== "") {
            params.append(key, String(val));
          }
        });
      }
      const qs = params.toString();
      return this.get<{ items: import("@platform/types").AdminHostSummary[]; total: number }>(
        `/admin/hosts${qs ? `?${qs}` : ""}`,
      );
    },
    getStations: (query?: { search?: string }) => {
      const qs = query?.search ? `?search=${encodeURIComponent(query.search)}` : "";
      return this.get<{ items: import("@platform/types").AdminStationSummary[]; total: number }>(
        `/admin/stations${qs}`,
      );
    },
    updateStation: (id: string, data: { submissionsEnabled?: boolean; name?: string }) =>
      this.patch<{ success: boolean; message: string; station: import("@platform/types").AdminStationSummary }>(
        `/admin/stations/${id}`,
        data,
      ),

    // Live Sessions
    getLiveSessions: (query?: { status?: string; hostId?: string }) => {
      const params = new URLSearchParams();
      if (query) {
        Object.entries(query).forEach(([key, val]) => {
          if (val !== undefined && val !== null && val !== "") {
            params.append(key, String(val));
          }
        });
      }
      const qs = params.toString();
      return this.get<{ items: import("@platform/types").AdminLiveSessionSummary[]; total: number }>(
        `/admin/live-sessions${qs ? `?${qs}` : ""}`,
      );
    },
    getLiveSession: (id: string) =>
      this.get<import("@platform/types").AdminLiveSessionSummary & { queue: any[] }>(
        `/admin/live-sessions/${id}`,
      ),

    // Owner's AI music check panel
    getAiMusicStatus: () => this.get<import("@platform/types").AdminAiMusicStatus>("/admin/ai-music"),
    setAiMusicBackCheck: (enabled: boolean) =>
      this.put<import("@platform/types").AdminAiMusicStatus>("/admin/ai-music/back-check", { enabled }),
    // Owner's income panel (the site's share after Stripe fees)
    getIncome: (timeZone: string) =>
      this.get<import("@platform/types").AdminIncomeReport>(
        `/admin/income?tz=${encodeURIComponent(timeZone)}`,
      ),

    // Financial Ledger
    getLedger: (query?: { page?: number; limit?: number }) => {
      const params = new URLSearchParams();
      if (query) {
        Object.entries(query).forEach(([key, val]) => {
          if (val !== undefined && val !== null) {
            params.append(key, String(val));
          }
        });
      }
      const qs = params.toString();
      return this.get<{ summary: import("@platform/types").AdminLedgerSummary; entries: import("@platform/types").AdminLedgerEntryDetail[]; total: number }>(
        `/admin/ledger${qs ? `?${qs}` : ""}`,
      );
    },
    createCompensatingLedgerEntry: (data: import("@platform/types").AdminCompensatingEntryDto) =>
      this.post<{ success: boolean; message: string; transactionId: string }>(
        "/admin/ledger/compensating",
        data,
      ),

    // Payments
    getPayments: (query?: import("@platform/types").AdminPaymentFilterDto) => {
      const params = new URLSearchParams();
      if (query) {
        Object.entries(query).forEach(([key, val]) => {
          if (val !== undefined && val !== null && val !== "") {
            params.append(key, String(val));
          }
        });
      }
      const qs = params.toString();
      return this.get<{ items: import("@platform/types").AdminPaymentSummary[]; total: number; page: number; limit: number }>(
        `/admin/payments${qs ? `?${qs}` : ""}`,
      );
    },
    getPayment: (id: string) =>
      this.get<import("@platform/types").AdminPaymentSummary & { allocations: any[]; ledgerEntries: any[] }>(
        `/admin/payments/${id}`,
      ),

    // Reconciliation
    getReconciliationReport: () =>
      this.get<import("@platform/types").AdminReconciliationReport>("/admin/reconciliation"),
    repairDiscrepancy: (data: import("@platform/types").AdminRepairDto) =>
      this.post<import("@platform/types").AdminRepairResult>("/admin/reconciliation/repair", data),

    // Reservations
    cleanupReservations: () =>
      this.post<{ success: boolean; expiredCount: number; message: string }>(
        "/admin/reservations/cleanup",
        {},
      ),

    // Audit Logs
    getAuditLogs: (query?: import("@platform/types").AdminAuditLogFilterDto) => {
      const params = new URLSearchParams();
      if (query) {
        Object.entries(query).forEach(([key, val]) => {
          if (val !== undefined && val !== null && val !== "") {
            params.append(key, String(val));
          }
        });
      }
      const qs = params.toString();
      return this.get<{ items: import("@platform/types").AdminAuditLogRecord[]; total: number; page: number; limit: number }>(
        `/admin/audit-logs${qs ? `?${qs}` : ""}`,
      );
    },

    // Media & Storage
    getMedia: (query?: import("@platform/types").AdminMediaFilterDto) => {
      const params = new URLSearchParams();
      if (query) {
        Object.entries(query).forEach(([key, val]) => {
          if (val !== undefined && val !== null && val !== "") {
            params.append(key, String(val));
          }
        });
      }
      const qs = params.toString();
      return this.get<{ items: import("@platform/types").AdminMediaSummary[]; total: number; page: number; limit: number }>(
        `/admin/media${qs ? `?${qs}` : ""}`,
      );
    },
    deleteMedia: (id: string, options?: { purgeS3?: boolean; reason?: string }) =>
      this.delete<{ success: boolean; message: string; trackId: string }>(
        `/admin/media/${id}`,
        { data: options },
      ),
    getStorageCleanupReport: () =>
      this.get<import("@platform/types").AdminStorageCleanupReport>("/admin/media/cleanup"),
    purgeStorageCandidates: (options?: { confirmed?: boolean }) =>
      this.post<{ success: boolean; purgedCount: number; message: string }>(
        "/admin/media/cleanup",
        options || {},
      ),

  };

  // Legal & Terms of Service API
  public legal = {
    getStatus: () =>
      this.get<import("@platform/types").LegalAcceptanceStatusResponse>(
        "/legal/status",
      ),
    recordAcceptance: (data: import("@platform/types").RecordLegalAcceptanceDto) =>
      this.post<{
        success: boolean;
        record: import("@platform/types").LegalAcceptanceRecord;
        currentVersion: string;
        isAccepted: boolean;
      }>("/legal/accept", data),
  };
}

export const createApiClient = (options?: ApiClientOptions): ApiClient => {
  return new ApiClient(options);
};
