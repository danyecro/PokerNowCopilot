// What the pages know about the cloud. The Firebase SDK lives only in the
// service worker; pages ask it with a CLOUD message and get this back.

export interface CloudStatus {
  signedIn: boolean;
  email: string | null;
  uid: string | null;
  /** Last private backup, ms since epoch (from F2 on). */
  lastBackupAt: number | null;
  /** The crew this account belongs to (from F3 on). */
  crew: string | null;
}

export type CloudOp = 'status' | 'signIn' | 'signUp' | 'signOut' | 'resetPassword';

export interface CloudReply {
  status: CloudStatus;
  /** Something went wrong; readable. */
  error?: string;
  /** Worked, with something to say (reset mail sent, profile not saved…). */
  note?: string;
}
