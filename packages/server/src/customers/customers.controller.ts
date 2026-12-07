import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  ApiErrorResponseSchema,
  CustomerLookupQuerySchema,
  CustomerResponseSchema,
  type CustomerLookupQuery,
  type CustomerResponse,
} from 'shared/schemas';
import { CustomersService } from './customers.service';

@ApiTags('customers')
@Controller('customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get('lookup')
  @ApiOperation({ summary: 'Look up a customer by email address' })
  @ApiOkResponse({
    description: 'Customer profile, currency, and coupons',
    standardSchema: CustomerResponseSchema,
  })
  @ApiBadRequestResponse({
    description: 'Invalid email format',
    standardSchema: ApiErrorResponseSchema,
  })
  @ApiNotFoundResponse({
    description: 'Customer not found',
    standardSchema: ApiErrorResponseSchema,
  })
  lookup(
    @Query({ schema: CustomerLookupQuerySchema }) query: CustomerLookupQuery,
  ): Promise<CustomerResponse> {
    return this.customersService.findByEmail(query.email);
  }
}
