import { supabase } from './supabaseClient';
import type {
  DevelopmentOfficer, Lead, Lookup, MonthlyActual, MonthlyTarget, Profile, Stage,
} from '../types';

export async function fetchLookups(): Promise<{
  stages: Stage[]; products: Lookup[]; sources: Lookup[];
  profiles: Profile[]; dos: DevelopmentOfficer[];
}> {
  const [stages, products, sources, profiles, dos] = await Promise.all([
    supabase.from('stages').select('*').order('sort_order'),
    supabase.from('products').select('*').order('name'),
    supabase.from('lead_sources').select('*').order('name'),
    supabase.from('profiles').select('*').order('full_name'),
    supabase.from('development_officers').select('*'),
  ]);
  return {
    stages: (stages.data ?? []) as Stage[],
    products: (products.data ?? []) as Lookup[],
    sources: (sources.data ?? []) as Lookup[],
    profiles: (profiles.data ?? []) as Profile[],
    dos: (dos.data ?? []) as DevelopmentOfficer[],
  };
}

export async function fetchLeads(): Promise<Lead[]> {
  const { data, error } = await supabase
    .from('leads_with_stale').select('*').order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Lead[];
}

export async function fetchTargets(month: string): Promise<MonthlyTarget[]> {
  const { data, error } = await supabase.from('monthly_targets').select('*').eq('month', month);
  if (error) throw new Error(error.message);
  return (data ?? []) as MonthlyTarget[];
}

export async function fetchActuals(month: string): Promise<MonthlyActual[]> {
  const { data, error } = await supabase
    .from('monthly_agent_actuals').select('*').eq('month', month);
  if (error) throw new Error(error.message);
  return (data ?? []) as MonthlyActual[];
}

export const profileName = (profiles: Profile[], id: string | null | undefined): string =>
  profiles.find((p) => p.id === id)?.full_name ?? '—';

export const doName = (
  dos: DevelopmentOfficer[], profiles: Profile[], doId: string | null | undefined,
): string => {
  const d = dos.find((x) => x.id === doId);
  return d ? profileName(profiles, d.profile_id) : '—';
};
