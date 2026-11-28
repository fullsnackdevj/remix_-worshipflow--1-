export interface Tag {
  id: string;
  name: string;
  color: string;
}

export type TabInstrument = "guitar" | "bass" | "piano";

/** A guitar/bass/piano tablature attached to a song. `content` is plain ASCII tab. */
export interface SongTab {
  id: string;
  label: string;          // e.g. "Intro Riff", "Solo", "Intro Piano"
  instrument: TabInstrument;
  tuning: string[];       // string/line labels (e.g. ["e","B","G","D","A","E"] or ["RH","LH"])
  capo: number;           // 0 = no capo
  content: string;        // ASCII tab (source of truth)
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  lyrics: string;
  chords: string;
  tabs?: SongTab[];
  tags: Tag[];
  video_url?: string;
  isFutureLineup?: boolean;
  created_at: string;
  updated_at: string;
  created_by_name?: string;
  created_by_photo?: string;
  updated_by_name?: string;
  updated_by_photo?: string;
}

// ── Shared domain types used across App, Dashboard, and AdminDashboard ────────

export interface Member {
  id: string;
  name: string;
  // Structured name fields — preferred over parsing `name` when present
  firstName?: string;
  middleInitial?: string;
  lastName?: string;
  phone: string;
  email: string;
  photo: string;
  roles: string[];
  status: "active" | "on-leave" | "inactive";
  notes: string;
  birthdate?: string; // "YYYY-MM-DD"
  userId?: string; // Auth User ID, used to match to Firebase Auth
  created_at?: string;
  updated_at?: string;
}

export interface ScheduleMember {
  memberId: string;
  name: string;
  photo: string;
  role: string;
}

export interface Schedule {
  id: string;
  date: string;
  serviceType?: string;
  eventName?: string;
  worshipLeader?: ScheduleMember | null;
  backupSingers?: ScheduleMember[];
  musicians?: ScheduleMember[];
  songLineup?: { joyful?: string; solemn?: string };
  assignments?: { role: string; members: ScheduleMember[] }[];
  notes?: string;
  created_by_name?: string;
  created_by_photo?: string;
  created_by_uid?: string;
  lineupAcks?: { userId: string; userName: string; photo?: string }[];
}

export type MinistryScheduleCategory =
  | "worship_leader"
  | "preacher"
  | "youth_facilitator"
  | "reminder"
  | "ushers"
  | "childrens_teachers"
  | "childrens_food_prep"
  | "discipleship_teacher"
  | "prayer_leader"
  | "cleaners"
  | "dishwashers";

export type PreacherServiceType = "sunday" | "midweek";

export interface WorshipLeaderScheduleItem {
  id: string;
  date: string; // YYYY-MM-DD
  month: string; // e.g. "November 2026"
  category?: MinistryScheduleCategory; // defaults to "worship_leader"
  preacherServiceType?: PreacherServiceType; // "sunday" | "midweek" for Sunday vs Mid-week schedules

  // Primary assigned member name, fellowship group (Cleaners/Dishwashers), or comma-joined team summary
  worshipLeader: string;
  worshipLeaderId?: string;
  worshipLeaderPhoto?: string;

  // Multi-person team assignments (Ushers, Children's Ministry Teachers, Food Prep)
  assignedMembers?: string[];

  // Specific role fields
  backupSingers: string[];
  backupSingerIds?: string[];
  isGuestSpeaker?: boolean; // True if this is a guest speaker / custom name (not a member)
  sermonTitle?: string; // For Preacher role
  topicSharing?: string; // For Youth Facilitator role
  fromCalendar?: boolean; // True if auto-pulled from main Service Calendar (allSchedules)

  completed?: boolean;
  notes?: string;
  created_at?: string;
  updated_at?: string;
}

export type MinistryScheduleItem = WorshipLeaderScheduleItem;



