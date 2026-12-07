import {
  Body,
  Headers,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  CreateOrderSchema,
  SimulatePaymentSchema,
  type CreateOrderInput,
  type OrderDetailsResponse,
  type OrderSummaryResponse,
  type SimulatePaymentInput,
} from 'shared/schemas';
import { OrdersService } from './orders.service';

@ApiTags('orders')
@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new order' })
  @ApiCreatedResponse({ description: 'Order created and expiration scheduled' })
  @ApiBadRequestResponse({
    description: 'Validation, stock, currency, or coupon error',
  })
  @ApiNotFoundResponse({ description: 'Customer or product not found' })
  create(
    @Body({ schema: CreateOrderSchema }) body: CreateOrderInput,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<OrderDetailsResponse> {
    return this.ordersService.create(body, idempotencyKey);
  }

  @Get()
  @ApiOperation({ summary: 'List all orders (newest first)' })
  @ApiOkResponse({ description: 'List of orders' })
  findAll(): Promise<OrderSummaryResponse[]> {
    return this.ordersService.findAll();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get full details of a single order' })
  @ApiOkResponse({ description: 'Order details with items and email logs' })
  @ApiNotFoundResponse({ description: 'Order not found' })
  findOne(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<OrderDetailsResponse> {
    return this.ordersService.findOne(id);
  }

  @Post(':id/pay')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Simulate a successful or failed payment attempt' })
  @ApiOkResponse({ description: 'Updated order details' })
  @ApiConflictResponse({
    description: 'Order is already paid, refunded, or expired',
  })
  @ApiNotFoundResponse({ description: 'Order not found' })
  simulatePayment(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body({ schema: SimulatePaymentSchema }) body: SimulatePaymentInput,
  ): Promise<OrderDetailsResponse> {
    return this.ordersService.simulatePayment(id, body);
  }

  @Post(':id/refund')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request a full refund for a paid order' })
  @ApiOkResponse({ description: 'Refunded order details' })
  @ApiConflictResponse({ description: 'Order is not eligible for refund' })
  @ApiNotFoundResponse({ description: 'Order not found' })
  refund(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<OrderDetailsResponse> {
    return this.ordersService.refund(id);
  }
}
