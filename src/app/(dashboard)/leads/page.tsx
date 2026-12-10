'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { formatDistanceToNow } from 'date-fns';
import { Flame, Loader2, Snowflake, Sun } from 'lucide-react';
import { cn } from '@/lib/utils';

interface LandingLead {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  product_interest: string | null;
  summary: string | null;
  classification: 'caliente' | 'tibio' | 'frio';
  score: number;
  created_at: string;
  updated_at: string;
}

const CLASSIFICATION_META = {
  caliente: {
    label: 'Caliente',
    icon: Flame,
    className: 'border-red-500/40 bg-red-500/10 text-red-400',
  },
  tibio: {
    label: 'Tibio',
    icon: Sun,
    className: 'border-amber-500/40 bg-amber-500/10 text-amber-400',
  },
  frio: {
    label: 'Frío',
    icon: Snowflake,
    className: 'border-sky-500/40 bg-sky-500/10 text-sky-400',
  },
} as const;

export default function LeadsPage() {
  const [leads, setLeads] = useState<LandingLead[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    const { data, error: fetchErr } = await supabase
      .from('landing_leads')
      .select(
        'id, name, phone, email, product_interest, summary, classification, score, created_at, updated_at'
      )
      .order('score', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(200);
    if (fetchErr) {
      setError(fetchErr.message);
      return;
    }
    setLeads((data ?? []) as LandingLead[]);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  // Realtime — new chat sessions from the landing page show up without
  // a manual refresh while an agent has this tab open.
  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel('landing-leads-page')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'landing_leads' },
        () => load()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [load]);

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-6">
        <h1 className="text-foreground text-xl font-semibold">
          Leads del chat web
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Conversaciones del bot de ventas en la página de inicio, clasificadas
          automáticamente por intención de compra.
        </p>
      </div>

      {error && (
        <p className="border-destructive/40 bg-destructive/10 text-destructive mb-4 rounded-lg border px-3 py-2 text-sm">
          {error}
        </p>
      )}

      {!leads ? (
        <div className="text-muted-foreground flex items-center justify-center py-20">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : leads.length === 0 ? (
        <p className="border-border text-muted-foreground rounded-lg border border-dashed py-16 text-center text-sm">
          Todavía no hay conversaciones desde el chat de la página de inicio.
        </p>
      ) : (
        <div className="border-border overflow-hidden rounded-xl border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50 text-muted-foreground text-xs tracking-wide uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Estado</th>
                <th className="px-4 py-3 font-medium">Contacto</th>
                <th className="px-4 py-3 font-medium">Interés</th>
                <th className="px-4 py-3 font-medium">Resumen</th>
                <th className="px-4 py-3 font-medium">Última actividad</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {leads.map((lead) => {
                const meta = CLASSIFICATION_META[lead.classification];
                const Icon = meta.icon;
                return (
                  <tr key={lead.id} className="hover:bg-muted/30 align-top">
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
                          meta.className
                        )}
                      >
                        <Icon className="h-3 w-3" />
                        {meta.label} · {lead.score}
                      </span>
                    </td>
                    <td className="text-foreground px-4 py-3">
                      <p className="font-medium">{lead.name ?? '—'}</p>
                      <p className="text-muted-foreground text-xs">
                        {lead.phone ?? lead.email ?? 'sin datos'}
                      </p>
                    </td>
                    <td className="text-muted-foreground px-4 py-3">
                      {lead.product_interest ?? '—'}
                    </td>
                    <td className="text-muted-foreground max-w-xs px-4 py-3">
                      {lead.summary ?? '—'}
                    </td>
                    <td className="text-muted-foreground px-4 py-3 text-xs whitespace-nowrap">
                      {formatDistanceToNow(new Date(lead.updated_at), {
                        addSuffix: true,
                      })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
