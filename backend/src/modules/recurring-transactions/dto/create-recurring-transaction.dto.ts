import {
  IsNumber,
  IsString,
  IsEnum,
  IsOptional,
  IsUUID,
  IsDateString,
  IsNotEmpty,
  IsInt,
  Min,
  ValidateIf,
} from 'class-validator';
import { PaymentMethod } from '../../../generated/prisma/client';

export class CreateRecurringTransactionDto {
  /**
   * Valor de cada lançamento gerado para o padrão.
   * @example 99.90
   */
  @IsNumber({ maxDecimalPlaces: 2 })
  amount!: number;

  /**
   * Descrição do gasto padrão (ex.: Aluguel, Salário).
   * @example "Assinatura do Streaming de Vídeo"
   */
  @IsString()
  @IsNotEmpty()
  description!: string;

  /**
   * Data de início (mês/ano de referência) no formato ISO.
   * @example "2024-04-01T00:00:00.000Z"
   */
  @IsDateString()
  startDate!: string;

  /**
   * Duração em meses. Nulo/omitido = sem término.
   * @example 12
   */
  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  @Min(1)
  durationMonths?: number | null;

  /**
   * ID único da categoria vinculada.
   * @example "c72df645-5d9c-497d-aa21-0a4ee728cb11"
   */
  @IsUUID()
  categoryId!: string;

  /**
   * Canal de pagamento (DEBIT ou CREDIT).
   * @example "DEBIT"
   */
  @IsEnum(PaymentMethod)
  @IsOptional()
  paymentMethod?: PaymentMethod = PaymentMethod.DEBIT;
}
