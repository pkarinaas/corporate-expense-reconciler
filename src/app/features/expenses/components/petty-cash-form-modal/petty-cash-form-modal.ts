import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  OnInit,
  output,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import {
  CashAdjustmentType,
  CreatePettyCashAdjustmentInput,
  PettyCashAdjustment,
  toCashFundImpact,
  toStoredAdjustmentAmount,
} from '../../../../core/models/petty-cash.model';

function nonZeroAmountValidator(
  control: AbstractControl<number | null>,
): ValidationErrors | null {
  const value = control.value;
  if (value === null || value === undefined || String(value).trim() === '') {
    return null;
  }

  const numeric = Number(value);
  return !Number.isFinite(numeric) || numeric === 0 ? { nonZero: true } : null;
}

/**
 * Modal dialog with a typed reactive form for creating or editing a petty cash adjustment.
 */
@Component({
  selector: 'app-petty-cash-form-modal',
  imports: [ReactiveFormsModule],
  templateUrl: './petty-cash-form-modal.html',
  styleUrl: './petty-cash-form-modal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onClose()',
  },
})
export class PettyCashFormModal implements OnInit {
  private readonly formBuilder = inject(NonNullableFormBuilder);

  readonly adjustment = input<PettyCashAdjustment | null>(null);
  readonly defaultDate = input.required<string>();
  readonly isSaving = input<boolean>(false);
  readonly errorMessage = input<string | null>(null);

  readonly saved = output<CreatePettyCashAdjustmentInput>();
  readonly closed = output<void>();

  readonly adjustmentForm = this.formBuilder.group({
    adjustment_type: this.formBuilder.control<CashAdjustmentType>('deposit', [Validators.required]),
    concept: ['', [Validators.required, Validators.maxLength(160)]],
    adjustment_date: ['', [Validators.required]],
    amount: new FormControl<number | null>(null, {
      validators: [Validators.required, nonZeroAmountValidator],
    }),
    provider_label: ['AP', [Validators.maxLength(24)]],
  });

  private readonly formEvents = toSignal(this.adjustmentForm.events, { initialValue: null });

  protected readonly isEditMode = computed(() => this.adjustment() !== null);

  protected readonly selectedType = computed<CashAdjustmentType>(() => {
    this.formEvents();
    return this.adjustmentForm.controls.adjustment_type.value;
  });

  protected readonly conceptError = computed(() => {
    this.formEvents();
    const control = this.adjustmentForm.controls.concept;
    if (!control.touched || control.valid) {
      return null;
    }
    return control.hasError('required')
      ? 'El concepto es obligatorio.'
      : 'El concepto supera el largo máximo permitido.';
  });

  protected readonly dateError = computed(() => {
    this.formEvents();
    const control = this.adjustmentForm.controls.adjustment_date;
    return control.touched && control.invalid ? 'La fecha es obligatoria.' : null;
  });

  protected readonly amountError = computed(() => {
    this.formEvents();
    const control = this.adjustmentForm.controls.amount;
    if (!control.touched || control.valid) {
      return null;
    }
    if (control.hasError('required')) {
      return 'El importe es obligatorio.';
    }
    return 'Ingresá un importe numérico distinto de cero.';
  });

  ngOnInit(): void {
    const existing = this.adjustment();
    if (existing) {
      this.adjustmentForm.reset({
        adjustment_type: existing.adjustment_type,
        concept: existing.concept,
        adjustment_date: existing.adjustment_date,
        amount: toCashFundImpact(existing.amount),
        provider_label: existing.provider_label,
      });
      return;
    }

    this.adjustmentForm.reset({
      adjustment_type: 'deposit',
      concept: '',
      adjustment_date: this.defaultDate(),
      amount: null,
      provider_label: 'AP',
    });
  }

  protected selectAdjustmentType(type: CashAdjustmentType): void {
    this.adjustmentForm.controls.adjustment_type.setValue(type);
    this.adjustmentForm.controls.adjustment_type.markAsDirty();
  }

  protected onClose(): void {
    if (!this.isSaving()) {
      this.closed.emit();
    }
  }

  protected onSubmit(): void {
    this.adjustmentForm.markAllAsTouched();
    if (this.adjustmentForm.invalid || this.isSaving()) {
      return;
    }

    const raw = this.adjustmentForm.getRawValue();
    const parsedImpactAmount = raw.amount === null ? NaN : Number(raw.amount);
    if (!Number.isFinite(parsedImpactAmount) || parsedImpactAmount === 0) {
      return;
    }

    this.saved.emit({
      adjustment_type: raw.adjustment_type,
      concept: raw.concept.trim(),
      adjustment_date: raw.adjustment_date,
      amount: toStoredAdjustmentAmount(parsedImpactAmount),
      provider_label: raw.provider_label.trim() || 'AP',
    });
  }
}
