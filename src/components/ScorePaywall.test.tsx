import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ScorePaywall from './ScorePaywall';

describe('guest scorecard', () => {
  it('shows the actual highlight and clearly distinguishes closing from starting another round', () => {
    const onClose = vi.fn();
    const onSignup = vi.fn();
    render(<ScorePaywall score={65} highlights={[{ text: 'You asked about the current vendor.', passed: true }]} onClose={onClose} onSignup={onSignup} />);

    expect(screen.getByText('You asked about the current vendor.')).toBeInTheDocument();
    expect(screen.getByText('Unlock the detailed feedback for this round.')).toBeInTheDocument();
    expect(screen.queryByText(/pivoted to discount|never asked for the next step|pushed back on price/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /another free call/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /back to homepage/i }));
    fireEvent.click(screen.getByRole('button', { name: /create a free account/i }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSignup).toHaveBeenCalledOnce();
  });
});
