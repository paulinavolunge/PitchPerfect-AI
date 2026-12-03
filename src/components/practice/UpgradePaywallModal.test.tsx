import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import UpgradePaywallModal from './UpgradePaywallModal';

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'qa' } }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock('@/utils/analytics', () => ({ trackEvent: vi.fn() }));

describe('practice upgrade limit', () => {
  it('explains a depleted allowance and lets the user return to the debrief without paying', () => {
    const onOpenChange = vi.fn();
    render(<MemoryRouter><UpgradePaywallModal open onOpenChange={onOpenChange} /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: /no practice rounds left/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
