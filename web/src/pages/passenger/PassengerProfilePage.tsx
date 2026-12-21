import { LanguageCode } from '@pravaha/contracts';
import { useMutation } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import React, { useState } from 'react';
import { usePassenger } from '../../context/PassengerContext';
import { passengerApi } from '../../services/passengerApi';

export const PassengerProfilePage: React.FC = () => {
  const { user, refreshUser, pushToast } = usePassenger();
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [preferredLanguage, setPreferredLanguage] = useState<LanguageCode>(
    user?.preferredLanguage ?? 'en'
  );
  const [wheelchairAssistance, setWheelchairAssistance] = useState(
    Boolean(user?.accessibilityPrefs?.wheelchairAssistance)
  );
  const [stepFreeRouteOnly, setStepFreeRouteOnly] = useState(
    Boolean(user?.accessibilityPrefs?.stepFreeRouteOnly)
  );

  const saveMutation = useMutation({
    mutationFn: () =>
      passengerApi.updatePreferences({
        fullName: fullName.trim() || undefined,
        preferredLanguage,
        accessibilityPrefs: {
          wheelchairAssistance,
          stepFreeRouteOnly,
        },
      }),
    onSuccess: async () => {
      await refreshUser();
      pushToast({ title: 'Preferences Saved', variant: 'success' });
    },
    onError: (err: Error) => {
      pushToast({ title: 'Update Failed', description: err.message, variant: 'error' });
    },
  });

  return (
    <div style={{ maxWidth: 600, display: 'flex', flexDirection: 'column', gap: 18 }}>
      <h1 style={{ fontSize: 24, fontWeight: 800, margin: 0 }}>Passenger Profile & Accessibility</h1>

      <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', borderRadius: 14, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
          Account: <strong>{user?.email || (user?.isGuest ? 'Guest Session' : user?.phone)}</strong> • Role: <strong>{user?.role}</strong>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
          <span>Full Name</span>
          <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className="ops-input" />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
          <span>Preferred Language</span>
          <select value={preferredLanguage} onChange={(e) => setPreferredLanguage(e.target.value as LanguageCode)} className="ops-input">
            <option value="en">English (en)</option>
            <option value="hi">Hindi (hi)</option>
            <option value="gu">Gujarati (gu)</option>
            <option value="mr">Marathi (mr)</option>
          </select>
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5 }}>
          <input type="checkbox" checked={wheelchairAssistance} onChange={(e) => setWheelchairAssistance(e.target.checked)} />
          <span>Request Wheelchair Assistance by default</span>
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5 }}>
          <input type="checkbox" checked={stepFreeRouteOnly} onChange={(e) => setStepFreeRouteOnly(e.target.checked)} />
          <span>Prefer Step-Free Station Routes</span>
        </label>

        <button type="button" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} className="btn btn-primary" style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Save size={15} /> {saveMutation.isPending ? 'Saving…' : 'Save Preferences'}
        </button>
      </div>
    </div>
  );
};
