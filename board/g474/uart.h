#ifndef UART_H
#define UART_H

#include <stdint.h>                                          // uint32_t and friends

void uart_init(void);                                        // clock, PA2/PA3 alternate function, baud rate, enable
void putchar_lp(char c);                                     // send one byte, blocking until the shifter is free
char getchar_lp(void);                                       // block until a byte arrives, then return it
void uart_puts(const char *s);                               // send a null-terminated string
void uart_flush(void);                                       // block until the last byte has fully shifted out (call before a reset)
void print_hex32(uint32_t val);                              // send a 32-bit value as 0xXXXXXXXX

#endif // UART_H
