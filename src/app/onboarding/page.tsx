import React from 'react';
import { OnboardingWizard } from '@/components/onboarding/OnboardingWizard';

export default function OnboardingPage() {
  return (
    <main className="min-h-screen bg-[var(--bg)] text-[var(--text-2)] flex flex-col justify-center">
      <OnboardingWizard />
    </main>
  );
}
