'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { chooseModel, getDisplayName, modelsKey, shortenDisplayName, useModels } from '@/lib/models';
import type { ModelListing } from '@/lib/types';
import { ErrorAlert } from '@/components/notice';
import { Button } from '@/components/ui/button';

export function ModelMenu({ listing, onPick }: { listing: ModelListing; onPick: (id: string) => void }) {
  const providers = [...new Set(listing.models.map(model => model.provider || 'Other'))];
  return <div className="space-y-2 p-2">
    {providers.map(provider => <div key={provider} role="group" aria-label={provider}>
      <p className="px-2 py-1 text-xs font-medium capitalize text-muted-foreground">{provider}</p>
      {listing.models.filter(model => (model.provider || 'Other') === provider).map(model => {
        const inUse = model.id === listing.chosen;
        return <Button key={model.id} type="button" variant="ghost" size="sm" disabled={!model.usable} aria-pressed={inUse}
          className="h-auto w-full justify-start whitespace-normal py-1.5 text-left" onClick={() => onPick(model.id)}>
          {inUse ? '✓ ' : ''}{shortenDisplayName(model.display)} · {!model.usable ? model.reason : inUse ? 'In use' : 'Ready'}
        </Button>;
      })}
    </div>)}
    <p className="border-t px-2 pt-2 text-xs text-muted-foreground">Applies to new reviews and chats.</p>
  </div>;
}

export function ModelPill() {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const models = useModels();
  const pick = useMutation({
    mutationFn: chooseModel,
    onSuccess: async listing => {
      client.setQueryData(modelsKey, listing);
      setOpen(false);
      await Promise.all(['models', 'review', 'reviews'].map(key => client.invalidateQueries({ queryKey: [key] })));
    },
  });
  if (!models.data) return models.isError ? <span className="text-xs text-muted-foreground">Model unavailable</span> : null;
  return <div className="relative">
    <Button type="button" variant="outline" size="sm" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(value => !value)}>
      Model: {getDisplayName(models.data.chosen, models.data)}<ChevronDown aria-hidden="true" className="size-3.5" />
    </Button>
    {open && <div className="absolute right-0 top-full z-50 mt-2 w-72 rounded-lg border bg-popover text-popover-foreground shadow-md">
      <ModelMenu listing={models.data} onPick={id => pick.mutate(id)} />
      {pick.isError && <div className="p-2"><ErrorAlert error={pick.error} /></div>}
    </div>}
  </div>;
}
