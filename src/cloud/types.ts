// What the pages know about the cloud. The Firebase SDK lives only in the
// service worker; pages ask it with a CLOUD message and get this back.

export interface CloudStatus {
  signedIn: boolean;
  email: string | null;
  uid: string | null;
  /** Last private backup, ms since epoch (from F2 on). */
  lastBackupAt: number | null;
  /** The crew this account belongs to: its name, and its id. */
  crew: string | null;
  crewId: string | null;
  /** The last exchange of hands with the crew, while this worker ran. */
  crewSync: CrewSyncResult | null;
  /**
   * This browser has backed up to this account before. When not, and the
   * account already has a backup, automatic backups wait: the backup here
   * would overwrite your own numbers, tags and names with this browser's.
   */
  linked: boolean;
}

export type CloudOp = 'status' | 'signIn' | 'signUp' | 'signOut' | 'resetPassword' | 'backup' | 'download'
  | 'crewCreate' | 'crewJoin' | 'crewLeave' | 'crewInfo' | 'crewRemove' | 'crewCode' | 'crewSync' | 'crewNote';

export interface CrewSyncResult {
  at: number;
  /** Hands of yours sent to the crew. */
  shared: number;
  /** Crew hands that were new here and are now counted. */
  pulled: number;
  /** Crew notes that changed. */
  notes?: number;
  error?: string;
}

export interface CrewMember { uid: string; name: string; joinedAt: number | null }
export interface CrewInfo {
  id: string;
  name: string;
  owner: boolean;
  code: string;
  members: CrewMember[];
}

export interface CloudReply {
  status: CloudStatus;
  /** Something went wrong; readable. */
  error?: string;
  /** Worked, with something to say (reset mail sent, profile not saved…). */
  note?: string;
  /** 'download': the cloud copy as a backup file's JSON. */
  backup?: string;
  /** The crew ops: the crew as it is now. */
  crew?: CrewInfo;
}

/** A backup on its way up: documents done of total; error when it stopped. */
export interface CloudProgress {
  done: number;
  total: number;
  finished: boolean;
  error?: string;
}
