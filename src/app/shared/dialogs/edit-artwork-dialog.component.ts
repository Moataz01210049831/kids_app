import { ChangeDetectionStrategy, Component, inject, type OnInit, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { IonIcon, ModalController } from '@ionic/angular';

import { ARTWORK_CATEGORIES } from '../../core/constants/catalog';
import type { ArtworkCategoryId } from '../../core/models';
import { ButtonComponent } from '../components/button/button.component';

export const ARTWORK_TITLE_MAX = 40;
export const ARTWORK_DESCRIPTION_MAX = 200;

export interface ArtworkEdit {
  title: string;
  description: string;
  category: ArtworkCategoryId;
}

/** Edits an artwork's title, description and category. Dismisses with ArtworkEdit and role "confirm". */
@Component({
  selector: 'app-edit-artwork-dialog',
  imports: [ReactiveFormsModule, MatFormField, MatLabel, MatInput, IonIcon, ButtonComponent],
  templateUrl: './edit-artwork-dialog.component.html',
  styleUrl: './dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EditArtworkDialogComponent implements OnInit {
  // Modal props (assigned directly by Ionic).
  artwork: ArtworkEdit = { title: '', description: '', category: 'drawing' };

  private readonly modalCtrl = inject(ModalController);

  protected readonly categories = ARTWORK_CATEGORIES;
  protected readonly titleMax = ARTWORK_TITLE_MAX;
  protected readonly descriptionMax = ARTWORK_DESCRIPTION_MAX;
  protected readonly title = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(ARTWORK_TITLE_MAX), Validators.pattern(/\S/)],
  });
  protected readonly description = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(ARTWORK_DESCRIPTION_MAX)],
  });
  protected readonly category = signal<ArtworkCategoryId>('drawing');

  ngOnInit(): void {
    this.title.setValue(this.artwork.title);
    this.description.setValue(this.artwork.description);
    this.category.set(this.artwork.category);
  }

  protected submit(): void {
    this.title.markAsTouched();
    this.description.markAsTouched();
    if (this.title.invalid || this.description.invalid) return;
    const result: ArtworkEdit = {
      title: this.title.value.trim(),
      description: this.description.value.trim(),
      category: this.category(),
    };
    void this.modalCtrl.dismiss(result, 'confirm');
  }

  protected cancel(): void {
    void this.modalCtrl.dismiss(null, 'cancel');
  }
}
