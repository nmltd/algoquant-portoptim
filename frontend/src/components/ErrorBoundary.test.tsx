import {render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {ErrorBoundary} from './ErrorBoundary';

function Broken(): never {
  throw new Error('render failed');
}

describe('ErrorBoundary', () => {
  it('shows its children when nothing fails', () => {
    render(<ErrorBoundary><p>Report</p></ErrorBoundary>);
    expect(screen.getByText('Report')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('replaces a page that throws with a reload prompt and logs the error', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ErrorBoundary><Broken/></ErrorBoundary>);
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong');
    expect(screen.getByRole('button', {name: 'Reload'})).toBeTruthy();
    expect(log).toHaveBeenCalled();
  });
});
