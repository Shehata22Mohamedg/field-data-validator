import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { normalizeSettings } from "@/lib/validation/engine";
import { normalizeSievingSettings } from "@/lib/sieving/engine";
import type { SettingsSnapshot } from "@/lib/settings-cache";

const asJson = (value: unknown): NonNullable<Json> => JSON.parse(JSON.stringify(value)) as NonNullable<Json>;

/** Read the single shared configuration; null means no authorized editor has saved it yet. */
export async function loadSharedSettings(): Promise<SettingsSnapshot | null> {
  const { data, error } = await supabase
    .from("shared_settings")
    .select("field_settings, sieving_settings, updated_at")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    settings: normalizeSettings(data.field_settings),
    sieving: normalizeSievingSettings(data.sieving_settings),
    updatedAt: data.updated_at,
  };
}

export async function saveSharedSettings(
  snapshot: Omit<SettingsSnapshot, "updatedAt">,
  userId: string,
): Promise<SettingsSnapshot> {
  const updatedAt = new Date().toISOString();
  const { data, error } = await supabase
    .from("shared_settings")
    .upsert(
      {
        id: 1,
        field_settings: asJson(snapshot.settings),
        sieving_settings: asJson(snapshot.sieving),
        updated_at: updatedAt,
        updated_by: userId,
      },
      { onConflict: "id" },
    )
    .select("field_settings, sieving_settings, updated_at")
    .single();
  if (error) throw error;
  return {
    settings: normalizeSettings(data.field_settings),
    sieving: normalizeSievingSettings(data.sieving_settings),
    updatedAt: data.updated_at,
  };
}
