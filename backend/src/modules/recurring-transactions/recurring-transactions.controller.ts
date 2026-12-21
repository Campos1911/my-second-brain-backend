import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  ParseIntPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { RecurringTransactionsService } from './recurring-transactions.service';
import { CreateRecurringTransactionDto } from './dto/create-recurring-transaction.dto';
import { UpdateRecurringTransactionDto } from './dto/update-recurring-transaction.dto';
import { LaunchRecurringTransactionsDto } from './dto/launch-recurring-transactions.dto';
import { GetCurrentUserId } from '../../common/decorators/get-current-user-id.decorator';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
  ApiParam,
} from '@nestjs/swagger';

@ApiTags('Gastos Padrões do Mês')
@ApiBearerAuth('access-token')
@Controller('recurring-transactions')
@UseGuards(AuthGuard('jwt'))
export class RecurringTransactionsController {
  constructor(
    private readonly recurringTransactionsService: RecurringTransactionsService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Cadastrar novo gasto padrão mensal',
  })
  @ApiResponse({
    status: 201,
    description: 'Gasto padrão salvo com sucesso.',
  })
  async create(
    @GetCurrentUserId() userId: string,
    @Body() dto: CreateRecurringTransactionDto,
  ) {
    return this.recurringTransactionsService.create(userId, dto);
  }

  @Post('launch')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Lançar/re-lançar gastos padrões no mês selecionado',
  })
  @ApiResponse({
    status: 200,
    description:
      'Resultado do lançamento. Se needsConfirmation=true, o mês já foi lançado e exige confirm=true para relançar.',
  })
  async launch(
    @GetCurrentUserId() userId: string,
    @Body() dto: LaunchRecurringTransactionsDto,
  ) {
    return this.recurringTransactionsService.launch(userId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'Listar gastos padrões cadastrados' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Retorna a lista de gastos padrões.' })
  async findAll(
    @GetCurrentUserId() userId: string,
    @Query('page', new ParseIntPipe({ optional: true })) page?: number,
    @Query('limit', new ParseIntPipe({ optional: true })) limit?: number,
  ) {
    return this.recurringTransactionsService.findAll(userId, page, limit);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Obter detalhes de um gasto padrão',
  })
  @ApiParam({
    name: 'id',
    description: 'ID do gasto padrão (UUID)',
    type: String,
  })
  @ApiResponse({ status: 200, description: 'Gasto padrão encontrado.' })
  async findOne(@Param('id') id: string, @GetCurrentUserId() userId: string) {
    return this.recurringTransactionsService.findOne(id, userId);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Atualizar ou pausar/ativar gasto padrão',
  })
  @ApiParam({
    name: 'id',
    description: 'ID do gasto padrão (UUID)',
    type: String,
  })
  @ApiResponse({
    status: 200,
    description: 'Gasto padrão atualizado com sucesso.',
  })
  async update(
    @Param('id') id: string,
    @GetCurrentUserId() userId: string,
    @Body() dto: UpdateRecurringTransactionDto,
  ) {
    return this.recurringTransactionsService.update(id, userId, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Excluir gasto padrão',
  })
  @ApiParam({
    name: 'id',
    description: 'ID do gasto padrão (UUID)',
    type: String,
  })
  @ApiResponse({
    status: 200,
    description: 'Gasto padrão removido de forma lógica.',
  })
  async remove(@Param('id') id: string, @GetCurrentUserId() userId: string) {
    return this.recurringTransactionsService.remove(id, userId);
  }
}
