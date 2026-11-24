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
import { CreateExpenseInput } from '../../../../core/models/expense.model';
import { StatementLine } from '../../../../core/models/statement.model';
import { getLineCurrency } from '../../utils/statement-formatters';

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
 * Modal dialog with a typed reactive form to create and immediately link a missing credit card expense.
 */
@Component({
  selector: 'app-create-expense-from-line-modal',
  imports: [ReactiveFormsModule],
  templateUrl: './create-expense-from-line-modal.html',
  styleUrl: './create-expense-from-line-modal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onClose()',
  },
})
export class CreateExpenseFromLineModal implements OnInit {
  private readonly formBuilder = inject(NonNullableFormBuilder);

  readonly statementLine = input.required<StatementLine>();
  readonly isSaving = input<boolean>(false);
  readonly errorMessage = input<string | null>(null);

  readonly submitted = output<CreateExpenseInput>();
  readonly closed = output<void>();

  readonly expenseForm = this.formBuilder.group({
    merchant: ['', [Validators.required, Validators.maxLength(160)]],
    concept: ['', [Validators.required, Validators.maxLength(120)]],
    purchase_date: ['', [Validators.required]],
    total_amount: new FormControl<number | null>(null, {
      validators: [Validators.required, nonZeroAmountValidator],
    }),
    receipt_number: ['', [Validators.maxLength(64)]],
  });

  private readonly formEvents = toSignal(this.expenseForm.events, { initialValue: null });

  protected readonly merchantError = computed(() => {
    this.formEvents();
    const control = this.expenseForm.controls.merchant;
    if (!control.touched || control.valid) {
      return null;
    }
    return control.hasError('required')
      ? 'La razón social es obligatoria.'
      : 'La razón social supera el largo máximo permitido.';
  });

  protected readonly conceptError = computed(() => {
    this.formEvents();
    const control = this.expenseForm.controls.concept;
    if (!control.touched || control.valid) {
      return null;
    }
    return control.hasError('required')
      ? 'El concepto es obligatorio.'
      : 'El concepto supera el largo máximo permitido.';
  });

  protected readonly dateError = computed(() => {
    this.formEvents();
    const control = this.expenseForm.controls.purchase_date;
    return control.touched && control.invalid ? 'La fecha es obligatoria.' : null;
  });

  protected readonly amountError = computed(() => {
    this.formEvents();
    const control = this.expenseForm.controls.total_amount;
    if (!control.touched || control.valid) {
      return null;
    }
    return control.hasError('required')
      ? 'El importe es obligatorio.'
      : 'Ingresá un importe distinto de cero.';
  });

  ngOnInit(): void {
    const line = this.statementLine();
    this.expenseForm.reset({
      merchant: line.merchant_raw.slice(0, 160),
      concept: '',
      purchase_date: line.transaction_date,
      total_amount: line.amount,
      receipt_number: line.coupon_number ?? '',
    });
  }

  protected onClose(): void {
    if (!this.isSaving()) {
      this.closed.emit();
    }
  }

  protected onSubmit(): void {
    this.expenseForm.markAllAsTouched();
    if (this.expenseForm.invalid || this.isSaving()) {
      return;
    }

    const raw = this.expenseForm.getRawValue();
    const parsedAmount = raw.total_amount === null ? Number.NaN : Number(raw.total_amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount === 0) {
      return;
    }

    this.submitted.emit({
      merchant: raw.merchant.trim(),
      concept: raw.concept.trim(),
      purchase_date: raw.purchase_date,
      total_amount: Math.round(parsedAmount * 100) / 100,
      currency: getLineCurrency(this.statementLine()),
      receipt_number: raw.receipt_number.trim() || null,
      payment_method: 'credit_card',
    });
  }
}
