import { Test, TestingModule } from '@nestjs/testing';
import { TransactionsService } from './transactions.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  NotFoundException,
  InternalServerErrorException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';

const mockPrismaService = {
  transaction: {
    create: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    findFirst: jest.fn(),
    aggregate: jest.fn(),
    update: jest.fn(),
    groupBy: jest.fn(),
  },
  category: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
  },
};

describe('TransactionsService', () => {
  let service: TransactionsService;
  let prisma: typeof mockPrismaService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TransactionsService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
      ],
    }).compile();

    service = module.get<TransactionsService>(TransactionsService);
    prisma = module.get(PrismaService);

    jest.clearAllMocks();
  });

  describe('create', () => {
    const userId = 'user-uuid-1';
    const createDto = {
      amount: 150.5,
      description: 'Supermercado',
      categoryId: 'category-uuid-1',
      paymentMethod: 'DEBIT' as const,
    };

    it('deve criar uma transação com sucesso quando a categoria for encontrada', async () => {
      prisma.category.findFirst.mockResolvedValue({
        id: createDto.categoryId,
        name: 'Alimentação',
        type: 'EXPENSE',
      });

      const expectedResult = {
        id: 'transaction-uuid-1',
        amount: new Prisma.Decimal(createDto.amount),
        description: createDto.description,
        date: new Date(),
        paymentMethod: createDto.paymentMethod,
        category: {
          id: createDto.categoryId,
          name: 'Alimentação',
          type: 'EXPENSE',
        },
      };

      prisma.transaction.create.mockResolvedValue(expectedResult);

      const result = await service.create(userId, createDto);

      expect(prisma.category.findFirst).toHaveBeenCalledWith({
        where: {
          id: createDto.categoryId,
          OR: [{ userId }, { userId: null }],
          deletedAt: null,
        },
      });
      expect(result).toEqual(expectedResult);
    });

    it('deve lançar NotFoundException quando a categoria não for localizada', async () => {
      prisma.category.findFirst.mockResolvedValue(null);

      await expect(service.create(userId, createDto)).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.transaction.create).not.toHaveBeenCalled();
    });
  });

  describe('getSummary', () => {
    const userId = 'user-uuid-1';

    it('deve calcular o resumo financeiro com base nas agregações do Prisma', async () => {
      prisma.transaction.aggregate
        .mockResolvedValueOnce({ _sum: { amount: new Prisma.Decimal(2000.0) } }) // Receita
        .mockResolvedValueOnce({ _sum: { amount: new Prisma.Decimal(850.5) } }); // Despesa

      const result = await service.getSummary(userId, 3, 2024);

      expect(result).toEqual({
        income: 2000.0,
        expense: 850.5,
        balance: 1149.5,
      });
    });

    it('deve retornar valores zerados quando não houver transações correspondentes', async () => {
      prisma.transaction.aggregate
        .mockResolvedValueOnce({ _sum: { amount: null } })
        .mockResolvedValueOnce({ _sum: { amount: null } });

      const result = await service.getSummary(userId, 3, 2024);

      expect(result).toEqual({
        income: 0,
        expense: 0,
        balance: 0,
      });
    });
  });

  describe('findAll', () => {
    const userId = 'user-uuid-1';

    it('deve filtrar por descrição ou nome da categoria quando search for informado', async () => {
      prisma.transaction.count.mockResolvedValue(1);
      prisma.transaction.findMany.mockResolvedValue([
        {
          id: 'tx-1',
          amount: new Prisma.Decimal(10),
          description: 'Mercado Central',
          date: new Date('2026-03-10T00:00:00.000Z'),
          paymentMethod: 'DEBIT',
          category: { id: 'cat-1', name: 'Alimentação', type: 'EXPENSE' },
        },
      ]);

      const result = await service.findAll(
        userId,
        1,
        15,
        3,
        2026,
        undefined,
        undefined,
        '  Mercado  ',
      );

      const expectedWhere = {
        userId,
        deletedAt: null,
        date: {
          gte: new Date(Date.UTC(2026, 2, 1, 0, 0, 0, 0)),
          lt: new Date(Date.UTC(2026, 3, 1, 0, 0, 0, 0)),
        },
        OR: [
          { description: { contains: 'Mercado', mode: 'insensitive' } },
          { category: { name: { contains: 'Mercado', mode: 'insensitive' } } },
        ],
      };

      expect(prisma.transaction.count).toHaveBeenCalledWith({
        where: expectedWhere,
      });
      expect(prisma.transaction.findMany).toHaveBeenCalledWith({
        where: expectedWhere,
        take: 15,
        skip: 0,
        select: expect.any(Object),
        orderBy: { date: 'desc' },
      });
      expect(result.meta.total).toBe(1);
    });

    it('não deve aplicar filtro de busca quando search estiver ausente', async () => {
      prisma.transaction.count.mockResolvedValue(0);
      prisma.transaction.findMany.mockResolvedValue([]);

      await service.findAll(userId, 1, 20, 3, 2026);

      expect(prisma.transaction.count).toHaveBeenCalledWith({
        where: {
          userId,
          deletedAt: null,
          date: {
            gte: new Date(Date.UTC(2026, 2, 1, 0, 0, 0, 0)),
            lt: new Date(Date.UTC(2026, 3, 1, 0, 0, 0, 0)),
          },
        },
      });
    });
  });

  describe('getCategoryBreakdown', () => {
    const userId = 'user-uuid-1';

    it('deve agrupar totais por categoria respeitando filtros e busca', async () => {
      prisma.transaction.groupBy.mockResolvedValue([
        {
          categoryId: 'cat-1',
          _sum: { amount: new Prisma.Decimal(300.5) },
          _count: { _all: 2 },
        },
        {
          categoryId: 'cat-2',
          _sum: { amount: new Prisma.Decimal(100) },
          _count: { _all: 1 },
        },
      ]);
      prisma.category.findMany.mockResolvedValue([
        { id: 'cat-1', name: 'Alimentação', type: 'EXPENSE' },
        { id: 'cat-2', name: 'Transporte', type: 'EXPENSE' },
      ]);

      const result = await service.getCategoryBreakdown(
        userId,
        3,
        2026,
        'cat-1,cat-2',
        'CREDIT',
        'merc',
      );

      expect(prisma.transaction.groupBy).toHaveBeenCalledWith({
        by: ['categoryId'],
        where: {
          userId,
          deletedAt: null,
          date: {
            gte: new Date(Date.UTC(2026, 2, 1, 0, 0, 0, 0)),
            lt: new Date(Date.UTC(2026, 3, 1, 0, 0, 0, 0)),
          },
          categoryId: { in: ['cat-1', 'cat-2'] },
          paymentMethod: 'CREDIT',
          OR: [
            { description: { contains: 'merc', mode: 'insensitive' } },
            { category: { name: { contains: 'merc', mode: 'insensitive' } } },
          ],
        },
        _sum: { amount: true },
        _count: { _all: true },
      });
      expect(prisma.category.findMany).toHaveBeenCalledWith({
        where: { id: { in: ['cat-1', 'cat-2'] } },
        select: { id: true, name: true, type: true },
      });
      expect(result).toEqual({
        data: [
          {
            categoryId: 'cat-1',
            categoryName: 'Alimentação',
            categoryType: 'EXPENSE',
            total: 300.5,
            count: 2,
          },
          {
            categoryId: 'cat-2',
            categoryName: 'Transporte',
            categoryType: 'EXPENSE',
            total: 100,
            count: 1,
          },
        ],
      });
    });

    it('deve retornar lista vazia quando não houver transações no agrupamento', async () => {
      prisma.transaction.groupBy.mockResolvedValue([]);

      const result = await service.getCategoryBreakdown(userId, 3, 2026);

      expect(result).toEqual({ data: [] });
      expect(prisma.category.findMany).not.toHaveBeenCalled();
    });
  });
});
