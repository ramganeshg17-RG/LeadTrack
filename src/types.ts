export type Role = 'master_admin' | 'admin' | 'agent';
export type StageCategory = 'open' | 'won' | 'lost';
export type MeetingStatus =
  | 'pending' | 'accepted' | 'rescheduled' | 'declined' | 'completed' | 'cancelled';

export interface Profile {
  id: string;
  role: Role;
  full_name: string;
  email: string;
  is_active: boolean;
  development_officer_id: string | null;
}

export interface DevelopmentOfficer {
  id: string;
  profile_id: string | null;
  code: string | null;
  is_active: boolean;
}

export interface Stage {
  id: string;
  name: string;
  category: StageCategory;
  sort_order: number;
  is_active: boolean;
}

export interface Lookup {
  id: string;
  name: string;
  is_active: boolean;
}

export interface Lead {
  id: string;
  agent_id: string;
  development_officer_id: string;
  name: string;
  mobile: string;
  area: string | null;
  occupation: string | null;
  source_id: string | null;
  product_interest_id: string | null;
  expected_annual_premium: number | null;
  actual_annual_premium: number | null;
  stage_id: string;
  notes: string | null;
  next_follow_up_date: string | null;
  issued_at: string | null;
  last_activity_at: string;
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
  // from leads_with_stale view
  stage_name?: string;
  stage_category?: StageCategory;
  is_stale?: boolean;
}

export interface StageHistory {
  id: string;
  lead_id: string;
  old_stage_id: string | null;
  new_stage_id: string;
  changed_by: string | null;
  created_at: string;
}

export interface Visit {
  id: string;
  lead_id: string;
  agent_id: string;
  visited_at: string;
  notes: string | null;
  outcome: string | null;
  created_by: string | null;
  created_at: string;
}

export interface MeetingRequest {
  id: string;
  lead_id: string | null;
  agent_id: string;
  requested_do_id: string;
  requested_for: string;
  status: MeetingStatus;
  rescheduled_to: string | null;
  decline_reason: string | null;
  outcome: string | null;
  completed_at: string | null;
  handled_by: string | null;
  created_at: string;
}

export interface MonthlyTarget {
  id: string;
  agent_id: string;
  month: string;
  leads_target: number;
  meetings_target: number;
  policies_target: number;
  premium_target: number;
}

export interface MonthlyActual {
  agent_id: string;
  month: string;
  leads_added: number;
  meetings_held: number;
  policies_issued: number;
  actual_premium: number;
}

/** Everything the pages need about who is logged in and lookup lists. */
export interface AppContext {
  profile: Profile;
  stages: Stage[];
  products: Lookup[];
  sources: Lookup[];
  profiles: Profile[]; // visible profiles (RLS-filtered)
  dos: DevelopmentOfficer[];
  refreshLookups: () => Promise<void>;
}

export type Page =
  | { name: 'dashboard' }
  | { name: 'leads'; preset?: LeadPreset }
  | { name: 'lead-detail'; leadId: string }
  | { name: 'meetings' }
  | { name: 'admin' };

export interface LeadPreset {
  agentId?: string;
  stageCategory?: StageCategory;
  staleOnly?: boolean;
  month?: string; // IST month YYYY-MM-01, filters created_at or issued_at per metric
  metric?: 'leads' | 'policies';
  label?: string;
}
