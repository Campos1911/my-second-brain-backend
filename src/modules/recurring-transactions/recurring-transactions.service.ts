import {
  Injectable,
  Logger,
  NotFoundException,
  InternalServerErrorException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { CreateRecurringTransactionDto } from './dto/create-recurring-transaction.dto';
import { UpdateRecurringTransactionDto } from './dto/update-recurring-transaction.dto';
import { LaunchRecurringTransactionsDto } from './dto/launch-recurring-transactions.dto';

type StandardTransactionWithCategory = Prisma.RecurringTransactionGetPayload<{
  select: typeof RecurringTransactionsService.prototype.recurringSelect;
}>;

@Injectable()
export class RecurringTransactionsService {
  private readonly logger = new Logger(RecurringTransactionsService.name);

  // Filtro de seleção padrão para as rotas CRUD externas
  readonly recurringSelect = {
    id: true,
    amount: true,
    description: true,
    startDate: true,
    durationMonths: true,
    isActive: true,
    paymentMethod: true,
    categoryId: true,
    category: {
      select: {
        id: true,
        name: true,
        type: true,
      },
    },
  } satisfies Prisma.RecurringTransactionSelect;

  constructor(private readonly prisma: PrismaService) {}

  // ==========================================
  // OPERAÇÕES CRUD (CHAMADAS PELA API REST)
  // ==========================================

  async create(userId: string, dto: CreateRecurringTransactionDto) {
    await this.ensureCategoryAccessible(userId, dto.categoryId);

    try {
      const parsedStartDate = new Date(dto.startDate);

      return await this.prisma.recurringTransaction.create({
        data: {
          amount: new Prisma.Decimal(dto.amount),
          description: dto.description.trim(),
          startDate: parsedStartDate,
          durationMonths: this.normalizeDurationMonths(dto.durationMonths),
          paymentMethod: dto.paymentMethod,
          userId,
          categoryId: dto.categoryId,
        },
        select: this.recurringSelect,
      });
    } catch (error) {
      this.logger.error(error);
      throw new InternalServerErrorException(
        'Erro interno ao salvar gasto padrão.',
      );
    }
  }

  async findAll(userId: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;

    const where: Prisma.RecurringTransactionWhereInput = {
      userId,
      deletedAt: null,
    };

    const [total, data] = await Promise.all([
      this.prisma.recurringTransaction.count({ where }),
      this.prisma.recurringTransaction.findMany({
        where,
        take: limit,
        skip,
        select: this.recurringSelect,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return {
      data,
      meta: {
        total,
        page,
        lastPage: Math.ceil(total / limit) || 1,
      },
    };
  }

  async findOne(id: string, userId: string) {
    const recurrence = await this.prisma.recurringTransaction.findFirst({
      where: {
        id,
        userId,
        deletedAt: null,
      },
      select: this.recurringSelect,
    });

    if (!recurrence) {
      throw new NotFoundException('Gasto padrão não localizado.');
    }

    return recurrence;
  }

  async update(id: string, userId: string, dto: UpdateRecurringTransactionDto) {
    await this.findOne(id, userId);

    if (dto.categoryId) {
      await this.ensureCategoryAccessible(userId, dto.categoryId);
    }

    const dataToUpdate: Prisma.RecurringTransactionUpdateInput = {};

    if (dto.amount !== undefined)
      dataToUpdate.amount = new Prisma.Decimal(dto.amount);
    if (dto.description !== undefined)
      dataToUpdate.description = dto.description.trim();
    if (dto.isActive !== undefined) dataToUpdate.isActive = dto.isActive;
    if (dto.paymentMethod !== undefined)
      dataToUpdate.paymentMethod = dto.paymentMethod;
    if (dto.durationMonths !== undefined) {
      dataToUpdate.durationMonths = this.normalizeDurationMonths(
        dto.durationMonths,
      );
    }
    if (dto.startDate !== undefined) {
      dataToUpdate.startDate = new Date(dto.startDate);
    }

    if (dto.categoryId !== undefined) {
      dataToUpdate.category = {
        connect: { id: dto.categoryId },
      };
    }

    try {
      return await this.prisma.recurringTransaction.update({
        where: { id, userId },
        data: dataToUpdate,
        select: this.recurringSelect,
      });
    } catch (error) {
      this.logger.error(error);
      throw new InternalServerErrorException('Erro ao atualizar o gasto padrão.');
    }
  }

  async remove(id: string, userId: string) {
    await this.findOne(id, userId);

    try {
      await this.prisma.recurringTransaction.update({
        where: { id, userId },
        data: {
          deletedAt: new Date(),
          isActive: false,
        },
      });
      return { message: 'Gasto padrão removido com sucesso.' };
    } catch (error) {
      this.logger.error(error);
      throw new InternalServerErrorException('Erro ao remover o gasto padrão.');
    }
  }

  // ==========================================
  // LANÇAMENTO MANUAL MENSAL
  // ==========================================

  async launch(userId: string, dto: LaunchRecurringTransactionsDto) {
    const { month, year, confirm } = dto;
    const { start, end } = this.getMonthRange(month, year);

    const existingCount = await this.countLaunchedTransactionsForMonth(
      userId,
      start,
      end,
    );

    if (existingCount > 0 && !confirm) {
      return {
        needsConfirmation: true,
        created: 0,
        removed: 0,
        existingCount,
        month,
        year,
      };
    }

    const standards = await this.prisma.recurringTransaction.findMany({
      where: {
        userId,
        deletedAt: null,
        isActive: true,
      },
      select: this.recurringSelect,
    });

    const eligible = standards.filter((s) =>
      this.isEligibleForMonth(s.startDate, s.durationMonths, month, year),
    );

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        let removed = 0;

        if (existingCount > 0 && confirm) {
          // Remove todos os lançamentos do mês vinculados a padrões (inclusive soft-deletados)
          // para não deixar lixo/duplicidade oculta ao relançar.
          const deleted = await tx.transaction.deleteMany({
            where: {
              userId,
              recurringTransactionId: { not: null },
              date: {
                gte: start,
                lt: end,
              },
            },
          });
          removed = deleted.count;
        }

        if (eligible.length === 0) {
          return { removed, created: 0 };
        }

        const created = await tx.transaction.createMany({
          data: eligible.map((s) => ({
            amount: s.amount,
            description: s.description,
            date: start,
            categoryId: s.categoryId,
            userId,
            paymentMethod: s.paymentMethod,
            recurringTransactionId: s.id,
          })),
        });

        return { removed, created: created.count };
      });

      this.logger.log(
        `Lançamento de gastos padrões: user=${userId} ${month}/${year} created=${result.created} removed=${result.removed}`,
      );

      return {
        needsConfirmation: false,
        created: result.created,
        removed: result.removed,
        existingCount,
        month,
        year,
      };
    } catch (error) {
      this.logger.error(error);
      throw new InternalServerErrorException(
        'Erro ao lançar gastos padrões do mês.',
      );
    }
  }

  async countLaunchedTransactionsForMonth(
    userId: string,
    start: Date,
    end: Date,
  ) {
    // Conta qualquer lançamento do mês vinculado a padrão (inclusive soft-deletado)
    // para evitar recriação duplicada/órfã quando o usuário removeu um lançamento.
    return this.prisma.transaction.count({
      where: {
        userId,
        recurringTransactionId: { not: null },
        date: {
          gte: start,
          lt: end,
        },
      },
    });
  }

  isEligibleForMonth(
    startDate: Date,
    durationMonths: number | null | undefined,
    targetMonth: number,
    targetYear: number,
  ): boolean {
    const start = new Date(startDate);
    const startIndex = start.getUTCFullYear() * 12 + start.getUTCMonth();
    const targetIndex = targetYear * 12 + (targetMonth - 1);
    const diff = targetIndex - startIndex;

    if (diff < 0) return false;
    if (durationMonths == null) return true;
    return diff < durationMonths;
  }

  getMonthRange(month: number, year: number) {
    const start = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
    const end = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
    return { start, end };
  }

  private normalizeDurationMonths(
    durationMonths: number | null | undefined,
  ): number | null {
    if (durationMonths === undefined || durationMonths === null) return null;
    return durationMonths;
  }

  private async ensureCategoryAccessible(userId: string, categoryId: string) {
    const category = await this.prisma.category.findFirst({
      where: {
        id: categoryId,
        OR: [{ userId }, { userId: null }],
        deletedAt: null,
      },
    });

    if (!category) {
      throw new NotFoundException(
        'A categoria especificada não existe ou está inacessível.',
      );
    }

    return category;
  }
}
