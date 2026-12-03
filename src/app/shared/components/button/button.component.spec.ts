import { TestBed } from '@angular/core/testing';

import { ButtonComponent } from './button.component';

describe('ButtonComponent', () => {
  function setup(inputs: Record<string, unknown> = {}) {
    const fixture = TestBed.createComponent(ButtonComponent);
    for (const [key, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(key, value);
    }
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('ion-button') as HTMLElement;
    return { fixture, button };
  }

  it('applies variant and size classes', () => {
    const { button } = setup({ variant: 'success', size: 'lg' });
    expect(button.classList).toContain('app-btn--success');
    expect(button.classList).toContain('app-btn--lg');
  });

  it('emits pressed on click', () => {
    const { fixture, button } = setup();
    let count = 0;
    fixture.componentInstance.pressed.subscribe(() => count++);
    button.click();
    expect(count).toBe(1);
  });

  it('does not emit while loading', () => {
    const { fixture, button } = setup({ loading: true });
    let count = 0;
    fixture.componentInstance.pressed.subscribe(() => count++);
    button.click();
    expect(count).toBe(0);
    expect(fixture.nativeElement.querySelector('ion-spinner')).toBeTruthy();
  });
});
