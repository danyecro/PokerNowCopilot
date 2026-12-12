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
  /**
   * This browser has backed up to this account before. When not, and the
   * account already has a backup, automatic backups wait: the backup here
   * would overwrite your own numbers, tags and names with this browser's.
   */
  linked: boolean;
}

export type CloudOp = 'status' | 'signIn' | 'signUp' | 'signOut' | 'resetPassword' | 'backup' | 'download';

export interface CloudReply {
  status: CloudStatus;
  /** Something went wrong; readable. */
  error?: string;
  /** Worked, with something to say (reset mail sent, profile not saved…). */
  note?: string;
  /** 'download': the cloud copy as a backup file's JSON. */
  backup?: string;
}

/** A backup on its way up: documents done of total; error when it stopped. */
export interface CloudProgress {
  done: number;
  total: number;
  finished: boolean;
  error?: string;
}
