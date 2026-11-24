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
  EditableStatementLine,
  StatementCurrency,
} from '../../../../core/models/statement.model';

export type StatementLineDraftPayload = Omit<EditableStatementLine, 'localId'>;

function nonZeroAmountValidator(control: AbstractControl<number | null>): ValidationErrors | null {
  const value = control.value;
  if (value === null || value === undefined) {
    return null;
  }
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric === 0) {
    return { nonZero: true };
  }
  return null;
}

/**
 * Modal dialog with a typed reactive form to add or edit a credit card statement line.
 */
@Component({
  selector: 'app-statement-line-modal',
  imports: [ReactiveFormsModule],
  templateUrl: './statement-line-modal.html',
  styleUrl: './statement-line-modal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onClose()',
  },
})
export class StatementLineModal implements OnInit {
  private readonly formBuilder = inject(NonNullableFormBuilder);

  readonly line = input<EditableStatementLine | null>(null);
  readonly defaultDate = input<string>('');

  readonly saved = output<StatementLineDraftPayload>();
  readonly closed = output<void>();

  readonly lineForm = this.formBuilder.group({
    transaction_date: ['', [Validators.required]],
    merchant: ['', [Validators.required, Validators.maxLength(180)]],
    amount: new FormControl<number | null>(null, {
      validators: [Validators.required, nonZeroAmountValidator],
    }),
    currency: this.formBuilder.control<StatementCurrency>('ARS', [Validators.required]),
    installment: ['', [Validators.maxLength(32)]],
    is_fee_or_tax: this.formBuilder.control<boolean>(false),
  });

  private readonly formEvents = toSignal(this.lineForm.events, { initialValue: null });

  protected readonly isEditing = computed(() => this.line() !== null);

  protected readonly selectedCurrency = computed<StatementCurrency>(() => {
    this.formEvents();
    return this.lineForm.controls.currency.value;
  });

  protected readonly dateError = computed(() => {
    this.formEvents();
    const control = this.lineForm.controls.transaction_date;
    return control.touched && control.invalid ? 'La fecha del consumo es obligatoria.' : null;
  });

  protected readonly merchantError = computed(() => {
    this.formEvents();
    const control = this.lineForm.controls.merchant;
    if (!control.touched || control.valid) {
      return null;
    }
    return control.hasError('required')
      ? 'El comercio o descripción es obligatorio.'
      : 'La descripción supera el largo máximo permitido.';
  });

  protected readonly amountError = computed(() => {
    this.formEvents();
    const control = this.lineForm.controls.amount;
    if (!control.touched || control.valid) {
      return null;
    }
    return control.hasError('required')
      ? 'El importe es obligatorio.'
      : 'Ingresá un importe distinto de cero.';
  });

  ngOnInit(): void {
    const target = this.line();
    if (target) {
      const normalizedCurrency: StatementCurrency =
        target.currency.trim().toUpperCase() === 'USD' ? 'USD' : 'ARS';

      this.lineForm.reset({
        transaction_date: target.transaction_date,
        merchant: target.merchant,
        amount: target.amount,
        currency: normalizedCurrency,
        installment: target.installment ?? '',
        is_fee_or_tax: target.is_fee_or_tax,
      });
      return;
    }

    this.lineForm.reset({
      transaction_date: this.defaultDate(),
      merchant: '',
      amount: null,
      currency: 'ARS',
      installment: '',
      is_fee_or_tax: false,
    });
  }

  protected selectCurrency(currency: StatementCurrency): void {
    this.lineForm.controls.currency.setValue(currency);
    this.lineForm.controls.currency.markAsDirty();
  }

  protected onClose(): void {
    this.closed.emit();
  }

  protected onSubmit(): void {
    this.lineForm.markAllAsTouched();
    if (this.lineForm.invalid) {
      return;
    }

    const raw = this.lineForm.getRawValue();
    const parsedAmount = raw.amount === null ? Number.NaN : Number(raw.amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount === 0) {
      return;
    }

    this.saved.emit({
      transaction_date: raw.transaction_date,
      merchant: raw.merchant.trim(),
      amount: Math.round(parsedAmount * 100) / 100,
      currency: raw.currency,
      installment: raw.installment.trim() || null,
      is_fee_or_tax: raw.is_fee_or_tax,
    });
  }
}
